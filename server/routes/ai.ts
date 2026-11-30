import { GoogleGenAI, Type } from '@google/genai';
import { Router, type Response } from 'express';
import { aiProvider, normalizeModel, sanitizeCustomerError } from '../ai/provider.ts';
import { config } from '../config.ts';
import {
  requireAuth,
  requireRegisteredUser,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { store } from '../store.ts';
import type { AttachmentInput, MessageAttachmentRef } from '../types.ts';

export const aiRouter = Router();

// Dedicated guest abuse protection (rate limit per user/IP window)
const guestRateHits = new Map<string, { count: number; resetAt: number }>();
function checkGuestRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = guestRateHits.get(key);
  if (!entry || now > entry.resetAt) {
    guestRateHits.set(key, { count: 1, resetAt: now + 10 * 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= 25;
}

async function resolveAttachmentRefs(
  userId: string,
  attachments: unknown
): Promise<{ inputs: AttachmentInput[]; refs: MessageAttachmentRef[] }> {
  if (!Array.isArray(attachments)) return { inputs: [], refs: [] };
  const inputs: AttachmentInput[] = [];
  const refs: MessageAttachmentRef[] = [];

  for (const raw of attachments.slice(0, 8)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : undefined;

    if (id) {
      const stored = await store.getAttachment(userId, id);
      if (stored) {
        inputs.push({
          id: stored.id,
          name: stored.name,
          mimeType: stored.mimeType,
          kind: stored.kind,
          size: stored.size,
          contentText: stored.contentText,
        });
        refs.push({
          id: stored.id,
          name: stored.name,
          mimeType: stored.mimeType,
          kind: stored.kind,
          size: stored.size,
          previewUrl: `/api/attachments/${stored.id}/content`,
        });
        continue;
      }
    }

    const name = String(item.name || 'file');
    const mimeType = String(item.mimeType || 'text/plain');
    const kind =
      mimeType.startsWith('image/')
        ? 'image'
        : mimeType.startsWith('video/')
        ? 'video'
        : 'file';

    inputs.push({
      name,
      mimeType,
      kind,
      size: Number(item.size || 0),
      contentText: typeof item.contentText === 'string' ? item.contentText : undefined,
      base64Data: typeof item.base64Data === 'string' ? item.base64Data : undefined,
    });
    refs.push({
      name,
      mimeType,
      kind,
      size: Number(item.size || 0),
    });
  }

  return { inputs, refs };
}

// Stateless Guest Streaming Endpoint — NEVER writes to authenticated conversations/messages DB
aiRouter.post('/guest/chat/stream', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const rateKey = `${req.ip || 'ip'}:${req.user!.id}`;
  if (!checkGuestRateLimit(rateKey)) {
    return res.status(429).json({
      error: 'Guest message limit reached for this interval. Sign in for higher limits or wait a few minutes.',
    });
  }

  const { prompt, history, attachments, responseStyle } = req.body || {};
  const promptText = typeof prompt === 'string' ? prompt.trim() : '';
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  if (!promptText && !hasAttachments) {
    return res.status(400).json({ error: 'Enter a message or attach a file to continue.' });
  }

  const { inputs } = await resolveAttachmentRefs(req.user!.id, attachments);
  const safeHistory = Array.isArray(history)
    ? history
        .slice(-20)
        .filter(
          (m): m is { role: 'user' | 'assistant'; content: string } =>
            Boolean(m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        )
    : [];

  const selectedModel = responseStyle === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen';

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (data: unknown) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent({ type: 'meta', temporary: true });

  let fullText = '';
  let citations: Array<{ title: string; uri: string }> = [];

  for await (const ev of aiProvider.stream({
    userId: req.user!.id,
    model: selectedModel,
    systemInstruction:
      'You are EXCLUSIVE AI, a clear, accurate, helpful general-purpose AI assistant.',
    history: safeHistory,
    prompt: promptText || 'Analyze the attached file(s).',
    attachments: inputs,
  })) {
    if (ev.type === 'chunk' && ev.text) {
      fullText += ev.text;
      sendEvent({ type: 'chunk', text: ev.text });
    } else if (ev.type === 'citations' && ev.citations) {
      citations = ev.citations;
      sendEvent({ type: 'citations', citations });
    } else if (ev.type === 'error') {
      sendEvent({ type: 'error', error: ev.error });
      res.end();
      return;
    }
  }

  sendEvent({
    type: 'done',
    temporary: true,
    content: fullText,
    citations,
  });
  res.end();
});

// Registered User Conversation Routes (Strictly block Guest sessions)
aiRouter.get('/conversations', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  res.json({ conversations: store.listConversations(req.user!.id, q) });
});

aiRouter.post('/conversations', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const { title, mode, model } = req.body || {};
  const conv = store.createConversation(
    req.user!.id,
    typeof title === 'string' ? title : 'New Conversation',
    mode || 'chat',
    normalizeModel(model)
  );
  res.status(201).json({ conversation: conv });
});

// Explicit opt-in import when a guest signs up / logs in and explicitly chooses to transfer their chat
aiRouter.post('/conversations/import-guest', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const { title, messages } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'No messages provided to transfer.' });
  }
  const cleanMessages = messages
    .filter(
      (m): m is { role: 'user' | 'assistant'; content: string; attachments?: MessageAttachmentRef[] } =>
        Boolean(m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    )
    .map((m) => ({
      role: m.role,
      content: m.content,
      attachments: Array.isArray(m.attachments) ? m.attachments.slice(0, 8) : undefined,
    }));

  if (cleanMessages.length === 0) {
    return res.status(400).json({ error: 'No valid messages provided.' });
  }

  const imported = store.importGuestConversation(
    req.user!.id,
    typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : cleanMessages[0].content.slice(0, 60),
    cleanMessages
  );
  if (!imported) {
    return res.status(403).json({ error: 'Unable to import conversation.' });
  }
  store.logAudit(req.user!.id, 'GUEST_CONVERSATION_IMPORTED', imported.id, 'Explicit user-approved transfer');
  res.status(201).json({ conversation: imported, messages: store.getMessages(req.user!.id, imported.id) || [] });
});

aiRouter.delete('/conversations', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const deletedCount = await store.deleteAllConversations(req.user!.id);
  store.logAudit(req.user!.id, 'CONVERSATIONS_CLEARED', 'conversations', `Deleted ${deletedCount} conversations`);
  res.json({ ok: true, deletedCount });
});

aiRouter.get('/conversations/:id', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const conv = store.getConversation(req.user!.id, id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
  const messages = store.getMessages(req.user!.id, id) || [];
  res.json({ conversation: conv, messages });
});

aiRouter.patch('/conversations/:id', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const { title } = req.body || {};
  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Title is required.' });
  }
  const updated = store.renameConversation(req.user!.id, id, title);
  if (!updated) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ conversation: updated });
});

aiRouter.delete('/conversations/:id', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const ok = await store.deleteConversation(req.user!.id, id);
  if (!ok) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ ok: true });
});

aiRouter.delete(
  '/conversations/:id/messages/:messageId',
  requireRegisteredUser,
  (req: AuthenticatedRequest, res: Response) => {
    const ok = store.deleteMessage(
      req.user!.id,
      String(req.params.id),
      String(req.params.messageId)
    );
    if (!ok) return res.status(404).json({ error: 'Message not found.' });
    res.json({ ok: true });
  }
);

aiRouter.post('/chat/stream', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const {
    conversationId,
    prompt,
    model,
    attachments,
    regenerateFromMessageId,
    editedMessageContent,
    systemInstruction,
    clientRequestId,
  } = req.body || {};

  const promptText = typeof prompt === 'string' ? prompt.trim() : '';
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  if (!promptText && !hasAttachments) {
    return res.status(400).json({ error: 'Enter a message or attach a file to continue.' });
  }

  const userId = req.user!.id;
  const effectivePrompt = promptText || 'Please analyze the attached file(s).';
  let conv = conversationId ? store.getConversation(userId, String(conversationId)) : null;
  if (!conv) {
    conv = store.createConversation(userId, effectivePrompt.slice(0, 60), 'chat', normalizeModel(model));
  }

  // Deduplicate if client reconnects with the same clientRequestId
  if (typeof clientRequestId === 'string' && clientRequestId) {
    const existingReply = store.findMessageByClientRequestId(userId, conv.id, clientRequestId);
    if (existingReply) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.write(`data: ${JSON.stringify({ type: 'meta', conversationId: conv.id, title: conv.title })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done', message: existingReply })}\n\n`);
      res.end();
      return;
    }
  }

  const { inputs, refs } = await resolveAttachmentRefs(userId, attachments);
  let historyList = store.getMessages(userId, conv.id) || [];

  if (typeof regenerateFromMessageId === 'string') {
    const truncated = store.truncateMessagesFrom(
      userId,
      conv.id,
      regenerateFromMessageId,
      typeof editedMessageContent === 'string' ? editedMessageContent : undefined
    );
    if (truncated) historyList = truncated;
  } else {
    store.appendMessage(userId, conv.id, {
      role: 'user',
      content: effectivePrompt,
      provider: 'user',
      attachments: refs,
    });
    historyList = store.getMessages(userId, conv.id) || [];
  }

  const priorHistory = historyList
    .slice(0, -1)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (data: unknown) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  sendEvent({ type: 'meta', conversationId: conv.id, title: conv.title });

  const prefs = store.getPreferences(userId);
  const preferredModel =
    prefs.responseStyle === 'fast' ? 'gemini-3.1-flash-lite' : conv.model;
  const selectedModel = normalizeModel(model || preferredModel);

  let fullText = '';
  let citations: Array<{ title: string; uri: string }> = [];
  let inputTokens = 0;
  let outputTokens = 0;

  for await (const ev of aiProvider.stream({
    userId,
    model: selectedModel,
    systemInstruction:
      typeof systemInstruction === 'string' && systemInstruction.trim()
        ? systemInstruction
        : 'You are EXCLUSIVE AI, a clear, accurate, helpful general-purpose AI assistant.',
    history: priorHistory,
    prompt: effectivePrompt,
    attachments: inputs,
  })) {
    if (ev.type === 'chunk' && ev.text) {
      fullText += ev.text;
      sendEvent({ type: 'chunk', text: ev.text });
    } else if (ev.type === 'citations' && ev.citations) {
      citations = ev.citations;
      sendEvent({ type: 'citations', citations });
    } else if (ev.type === 'usage' && ev.usage) {
      inputTokens = ev.usage.inputTokens;
      outputTokens = ev.usage.outputTokens;
    } else if (ev.type === 'error') {
      sendEvent({ type: 'error', error: ev.error });
      res.end();
      return;
    }
  }

  const assistantMsg = store.appendMessage(userId, conv.id, {
    role: 'assistant',
    clientRequestId: typeof clientRequestId === 'string' ? clientRequestId : undefined,
    content: fullText,
    provider: aiProvider.name,
    model: selectedModel,
    citations,
    tokenCount: inputTokens + outputTokens,
  });

  store.recordUsage({
    userId,
    provider: aiProvider.name,
    model: selectedModel,
    workflow: 'chat',
    inputTokens,
    outputTokens,
  });

  sendEvent({
    type: 'done',
    message: assistantMsg,
    usage: { inputTokens, outputTokens },
  });
  res.end();
});

aiRouter.post('/research', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { query, depth, model } = req.body || {};
  if (typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Research query is required.' });
  }
  try {
    const selectedModel = normalizeModel(model);
    const result = await aiProvider.generate({
      userId: req.user!.id,
      model: selectedModel,
      useSearchGrounding: true,
      systemInstruction:
        'You are EXCLUSIVE Research. Break down the question, compare verified findings, and produce a structured Markdown report. Only cite sources returned by search grounding; never invent citations.',
      history: [],
      prompt: `Research depth: ${depth || 'comprehensive'}\n\nQuestion: ${query.trim()}`,
    });

    if (!req.user!.isGuest) {
      store.recordUsage({
        userId: req.user!.id,
        provider: aiProvider.name,
        model: selectedModel,
        workflow: 'research',
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      });
    }

    res.json({
      report: result.text,
      citations: result.citations,
      grounded: true,
    });
  } catch (err) {
    res.status(502).json({ error: sanitizeCustomerError(err) });
  }
});

aiRouter.post('/documents', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { action, content, instructions, model } = req.body || {};
  if (typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ error: 'Document content or topic is required.' });
  }
  try {
    const selectedModel = normalizeModel(model);
    const result = await aiProvider.generate({
      userId: req.user!.id,
      model: selectedModel,
      systemInstruction:
        'You are EXCLUSIVE Documents. Produce crisp, well-structured Markdown suitable for professional reports, editing, summarization, or rewriting.',
      history: [],
      prompt: `Task: ${action || 'draft'}\nInstructions: ${instructions || 'Produce clean structured output.'}\n\nSource/Topic:\n${content}`,
    });

    if (!req.user!.isGuest) {
      store.recordUsage({
        userId: req.user!.id,
        provider: aiProvider.name,
        model: selectedModel,
        workflow: 'documents',
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      });
    }

    res.json({ result: result.text });
  } catch (err) {
    res.status(502).json({ error: sanitizeCustomerError(err) });
  }
});

aiRouter.post('/learning', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { topic, level, mode, studentAnswer, model } = req.body || {};
  if (typeof topic !== 'string' || !topic.trim()) {
    return res.status(400).json({ error: 'Topic is required.' });
  }
  try {
    const selectedModel = normalizeModel(model);
    const prompt =
      mode === 'review'
        ? `Topic: ${topic}\nLevel: ${level || 'intermediate'}\nReview this student answer constructively and explain any mistakes:\n${studentAnswer || ''}`
        : `Topic: ${topic}\nLevel: ${level || 'intermediate'}\nMode: ${mode || 'explain'}\nProvide step-by-step instruction, concrete worked examples, and 3 practice exercises.`;

    const result = await aiProvider.generate({
      userId: req.user!.id,
      model: selectedModel,
      systemInstruction:
        'You are EXCLUSIVE Learning, a patient, rigorous educator. Adapt depth to the requested knowledge level.',
      history: [],
      prompt,
    });

    if (!req.user!.isGuest) {
      store.recordUsage({
        userId: req.user!.id,
        provider: aiProvider.name,
        model: selectedModel,
        workflow: 'learning',
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      });
    }

    res.json({ content: result.text });
  } catch (err) {
    res.status(502).json({ error: sanitizeCustomerError(err) });
  }
});

aiRouter.post('/images/generate', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const { prompt } = req.body || {};
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Image prompt is required.' });
  }
  if (!config.imageGenApiKey) {
    return res.status(501).json({
      error: 'Image synthesis service is not configured on this server.',
      providerConfigured: false,
    });
  }
  res.status(501).json({
    error: 'Image synthesis requires an active image service quota.',
    providerConfigured: true,
  });
});

aiRouter.post('/agent/plan', requireRegisteredUser, async (req: AuthenticatedRequest, res: Response) => {
  const { instruction, files, runtimeTarget, activeFile } = req.body || {};
  if (typeof instruction !== 'string' || !instruction.trim()) {
    return res.status(400).json({ error: 'Coding agent instruction is required.' });
  }
  if (!config.geminiApiKey) {
    return res.status(500).json({ error: 'EXCLUSIVE AI coding service is not configured on the server.' });
  }

  try {
    const fileList: Array<{ path: string; content: string }> = Array.isArray(files)
      ? files.slice(0, 20).map((f) => ({
          path: String(f.path || ''),
          content: String(f.content || '').slice(0, 12000),
        }))
      : [];

    const contextBlock = fileList
      .map((f) => `--- FILE: ${f.path} ---\n${f.content}`)
      .join('\n\n');

    const ai = new GoogleGenAI({
      apiKey: config.geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Runtime target: ${runtimeTarget || 'termux-local'}
Active file: ${activeFile || 'none'}
User instruction: ${instruction.trim()}

Actual project files provided by the runtime bridge:
${contextBlock || '(No files in workspace yet)'}`,
      config: {
        systemInstruction:
          'You are the EXCLUSIVE AI Coding Agent. Reason strictly from the provided project files; never invent unseen files. Propose concrete file edits and shell commands. Mark any destructive command (rm, reset, push --force, secret changes, package installs) with requiresApproval: true.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            analysis: { type: Type.STRING },
            proposedEdits: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  action: { type: Type.STRING },
                  content: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: ['path', 'action', 'content', 'rationale'],
              },
            },
            proposedCommands: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  command: { type: Type.STRING },
                  destructive: { type: Type.BOOLEAN },
                  rationale: { type: Type.STRING },
                },
                required: ['command', 'destructive', 'rationale'],
              },
            },
          },
          required: ['analysis', 'proposedEdits', 'proposedCommands'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim());
    store.logAudit(
      req.user!.id,
      'AGENT_PLAN_GENERATED',
      activeFile || 'workspace',
      instruction.trim().slice(0, 120)
    );
    store.recordUsage({
      userId: req.user!.id,
      provider: 'exclusive-engine',
      model: 'exclusive-standard',
      workflow: 'coding-agent',
      inputTokens: response.usageMetadata?.promptTokenCount || 0,
      outputTokens: response.usageMetadata?.candidatesTokenCount || 0,
    });

    res.json({ plan: parsed, requiresExplicitUserApproval: true });
  } catch (err) {
    res.status(502).json({ error: sanitizeCustomerError(err) });
  }
});

aiRouter.get('/usage', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  const records = store.getUsage(req.user!.id).map((u) => ({
    id: u.id,
    workflow: u.workflow,
    tier: u.model.includes('lite') ? 'Fast' : 'Balanced',
    inputTokens: u.inputTokens,
    outputTokens: u.outputTokens,
    createdAt: u.createdAt,
  }));
  res.json({ records });
});

aiRouter.get('/audit', requireRegisteredUser, (req: AuthenticatedRequest, res: Response) => {
  res.json({ logs: store.getAuditLogs(req.user!.id) });
});
