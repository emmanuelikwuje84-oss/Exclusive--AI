import { GoogleGenAI, Type } from '@google/genai';
import { Router, type Response } from 'express';
import { aiProvider, normalizeModel } from '../ai/provider.ts';
import { config } from '../config.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { store } from '../store.ts';
import type { AttachmentInput } from '../types.ts';

export const aiRouter = Router();

aiRouter.use(requireAuth);

aiRouter.get('/conversations', (req: AuthenticatedRequest, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  res.json({ conversations: store.listConversations(req.user!.id, q) });
});

aiRouter.post('/conversations', (req: AuthenticatedRequest, res: Response) => {
  const { title, mode, model } = req.body || {};
  const conv = store.createConversation(
    req.user!.id,
    typeof title === 'string' ? title : 'New Conversation',
    mode || 'chat',
    normalizeModel(model)
  );
  res.status(201).json({ conversation: conv });
});

aiRouter.get('/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const conv = store.getConversation(req.user!.id, id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
  const messages = store.getMessages(req.user!.id, id) || [];
  res.json({ conversation: conv, messages });
});

aiRouter.patch('/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const { title } = req.body || {};
  if (typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Title is required.' });
  }
  const updated = store.renameConversation(req.user!.id, id, title);
  if (!updated) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ conversation: updated });
});

aiRouter.delete('/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = String(req.params.id);
  const ok = store.deleteConversation(req.user!.id, id);
  if (!ok) return res.status(404).json({ error: 'Conversation not found.' });
  res.json({ ok: true });
});

aiRouter.post('/chat/stream', async (req: AuthenticatedRequest, res: Response) => {
  const {
    conversationId,
    prompt,
    model,
    attachments,
    regenerateFromMessageId,
    editedMessageContent,
    systemInstruction,
  } = req.body || {};

  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  const userId = req.user!.id;
  let conv = conversationId ? store.getConversation(userId, String(conversationId)) : null;
  if (!conv) {
    conv = store.createConversation(userId, prompt.trim().slice(0, 60), 'chat', normalizeModel(model));
  }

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
    const cleanAttachments: AttachmentInput[] = Array.isArray(attachments)
      ? attachments.slice(0, 4).map((a) => ({
          name: String(a.name || 'file'),
          mimeType: String(a.mimeType || 'text/plain'),
          size: Number(a.size || 0),
          contentText: typeof a.contentText === 'string' ? a.contentText : undefined,
          base64Data: typeof a.base64Data === 'string' ? a.base64Data : undefined,
        }))
      : [];

    store.appendMessage(userId, conv.id, {
      role: 'user',
      content: prompt.trim(),
      provider: 'user',
      attachments: cleanAttachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
      })),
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

  const selectedModel = normalizeModel(model || conv.model);
  let fullText = '';
  let citations: Array<{ title: string; uri: string }> = [];
  let inputTokens = 0;
  let outputTokens = 0;

  for await (const ev of aiProvider.stream({
    model: selectedModel,
    systemInstruction:
      typeof systemInstruction === 'string' && systemInstruction.trim()
        ? systemInstruction
        : 'You are EXCLUSIVE AI, a clear, accurate, helpful general-purpose AI assistant.',
    history: priorHistory,
    prompt: prompt.trim(),
    attachments: Array.isArray(attachments) ? attachments.slice(0, 4) : [],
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

aiRouter.post('/research', async (req: AuthenticatedRequest, res: Response) => {
  const { query, depth, model } = req.body || {};
  if (typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Research query is required.' });
  }
  try {
    const selectedModel = normalizeModel(model);
    const result = await aiProvider.generate({
      model: selectedModel,
      useSearchGrounding: true,
      systemInstruction:
        'You are EXCLUSIVE Research. Break down the question, compare verified findings, and produce a structured Markdown report. Only cite sources returned by search grounding; never invent citations.',
      history: [],
      prompt: `Research depth: ${depth || 'comprehensive'}\n\nQuestion: ${query.trim()}`,
    });

    store.recordUsage({
      userId: req.user!.id,
      provider: aiProvider.name,
      model: selectedModel,
      workflow: 'research',
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    });

    res.json({
      report: result.text,
      citations: result.citations,
      usage: result.usage,
      grounded: true,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Research request failed' });
  }
});

aiRouter.post('/documents', async (req: AuthenticatedRequest, res: Response) => {
  const { action, content, instructions, model } = req.body || {};
  if (typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ error: 'Document content or topic is required.' });
  }
  try {
    const selectedModel = normalizeModel(model);
    const result = await aiProvider.generate({
      model: selectedModel,
      systemInstruction:
        'You are EXCLUSIVE Documents. Produce crisp, well-structured Markdown suitable for professional reports, editing, summarization, or rewriting.',
      history: [],
      prompt: `Task: ${action || 'draft'}\nInstructions: ${instructions || 'Produce clean structured output.'}\n\nSource/Topic:\n${content}`,
    });

    store.recordUsage({
      userId: req.user!.id,
      provider: aiProvider.name,
      model: selectedModel,
      workflow: 'documents',
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    });

    res.json({ result: result.text, usage: result.usage });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Document request failed' });
  }
});

aiRouter.post('/learning', async (req: AuthenticatedRequest, res: Response) => {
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
      model: selectedModel,
      systemInstruction:
        'You are EXCLUSIVE Learning, a patient, rigorous educator. Adapt depth to the requested knowledge level.',
      history: [],
      prompt,
    });

    store.recordUsage({
      userId: req.user!.id,
      provider: aiProvider.name,
      model: selectedModel,
      workflow: 'learning',
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
    });

    res.json({ content: result.text, usage: result.usage });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Learning request failed' });
  }
});

aiRouter.post('/images/generate', async (req: AuthenticatedRequest, res: Response) => {
  const { prompt } = req.body || {};
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return res.status(400).json({ error: 'Image prompt is required.' });
  }
  if (!config.imageGenApiKey) {
    return res.status(501).json({
      error:
        'Image generation provider is not configured yet. Text models do not generate images; configure IMAGE_GEN_API_KEY (or select a dedicated image generation provider) in Settings -> Secrets.',
      providerConfigured: false,
    });
  }
  res.status(501).json({
    error: 'External image generation provider integration requires verified billing credentials.',
    providerConfigured: true,
  });
});

aiRouter.post('/agent/plan', async (req: AuthenticatedRequest, res: Response) => {
  const { instruction, files, runtimeTarget, activeFile } = req.body || {};
  if (typeof instruction !== 'string' || !instruction.trim()) {
    return res.status(400).json({ error: 'Coding agent instruction is required.' });
  }
  if (!config.geminiApiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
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
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      workflow: 'coding-agent',
      inputTokens: response.usageMetadata?.promptTokenCount || 0,
      outputTokens: response.usageMetadata?.candidatesTokenCount || 0,
    });

    res.json({ plan: parsed, requiresExplicitUserApproval: true });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Agent planning failed' });
  }
});

aiRouter.get('/usage', (req: AuthenticatedRequest, res: Response) => {
  res.json({ records: store.getUsage(req.user!.id) });
});

aiRouter.get('/audit', (req: AuthenticatedRequest, res: Response) => {
  res.json({ logs: store.getAuditLogs(req.user!.id) });
});
