import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { config } from '../config.ts';
import { store } from '../store.ts';
import type { AttachmentInput } from '../types.ts';

export interface AIRequestPayload {
  userId?: string;
  model: string;
  systemInstruction?: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  prompt: string;
  attachments?: AttachmentInput[];
  useSearchGrounding?: boolean;
  thinkingLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface AIStreamEvent {
  type: 'chunk' | 'citations' | 'usage' | 'done' | 'error';
  text?: string;
  citations?: Array<{ title: string; uri: string }>;
  usage?: { inputTokens: number; outputTokens: number };
  error?: string;
}

export interface AIProvider {
  readonly name: string;
  isConfigured(): boolean;
  generate(payload: AIRequestPayload): Promise<{
    text: string;
    citations: Array<{ title: string; uri: string }>;
    usage: { inputTokens: number; outputTokens: number };
  }>;
  stream(payload: AIRequestPayload): AsyncIterable<AIStreamEvent>;
}

const ALLOWED_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

export function normalizeModel(model?: string): string {
  if (model && ALLOWED_MODELS.has(model)) return model;
  return 'gemini-4-hydrogen';
}

export function sanitizeCustomerError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('api_key') ||
    lower.includes('api key') ||
    lower.includes('permission_denied') ||
    lower.includes('not configured')
  ) {
    return 'EXCLUSIVE AI intelligence service is temporarily unavailable due to server configuration.';
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return 'EXCLUSIVE AI is experiencing high demand. Please wait a moment and try again.';
  }
  if (lower.includes('unsupported') || lower.includes('invalid argument') || lower.includes('codec')) {
    return 'One of the attached media files uses a format or size that cannot be processed right now.';
  }
  return raw
    .replace(/gemini[\w.-]*/gi, 'EXCLUSIVE AI')
    .replace(/google\s+genai/gi, 'EXCLUSIVE AI')
    .replace(/GEMINI_API_KEY/g, 'server credentials') || 'EXCLUSIVE AI encountered an error processing your request.';
}

type ContentPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { mimeType: string; fileUri: string } };

async function uploadLargeMediaToEngine(
  ai: GoogleGenAI,
  buffer: Buffer,
  mimeType: string,
  displayName: string
): Promise<{ mimeType: string; fileUri: string }> {
  const bytes = new Uint8Array(buffer);
  const blob = new Blob([bytes], { type: mimeType });
  const uploaded = await ai.files.upload({
    file: blob,
    config: { mimeType, displayName },
  });

  if (!uploaded.name) {
    throw new Error('Media upload did not return a file reference.');
  }

  let fileMeta = uploaded;
  const maxPolls = 20;
  for (let i = 0; i < maxPolls; i += 1) {
    const state = String(fileMeta.state || '').toUpperCase();
    if (state === 'ACTIVE') break;
    if (state === 'FAILED') {
      throw new Error('Attached video format could not be processed.');
    }
    await new Promise((r) => setTimeout(r, 1000));
    fileMeta = await ai.files.get({ name: uploaded.name });
  }

  if (!fileMeta.uri) {
    throw new Error('Attached media is not ready for analysis.');
  }

  return {
    mimeType: fileMeta.mimeType || mimeType,
    fileUri: fileMeta.uri,
  };
}

async function buildParts(
  ai: GoogleGenAI,
  userId: string | undefined,
  prompt: string,
  attachments: AttachmentInput[] = []
): Promise<ContentPart[]> {
  const parts: ContentPart[] = [];

  for (const att of attachments.slice(0, 8)) {
    let resolvedMime = att.mimeType;
    let resolvedName = att.name;
    let contentText = att.contentText;
    let buffer: Buffer | undefined;

    if (att.id && userId) {
      const stored = await store.getAttachment(userId, att.id);
      if (stored) {
        resolvedMime = stored.mimeType;
        resolvedName = stored.name;
        contentText = stored.contentText ?? contentText;
        buffer = stored.buffer;
      }
    }

    if (!buffer && att.base64Data) {
      buffer = Buffer.from(att.base64Data, 'base64');
    }

    if (resolvedMime.startsWith('image/') && buffer) {
      parts.push({
        inlineData: {
          mimeType: resolvedMime,
          data: buffer.toString('base64'),
        },
      });
    } else if (resolvedMime === 'application/pdf' && buffer) {
      if (buffer.byteLength <= 12 * 1024 * 1024) {
        parts.push({
          inlineData: {
            mimeType: 'application/pdf',
            data: buffer.toString('base64'),
          },
        });
      } else {
        const uploaded = await uploadLargeMediaToEngine(ai, buffer, 'application/pdf', resolvedName);
        parts.push({ fileData: uploaded });
      }
    } else if (resolvedMime.startsWith('video/') && buffer) {
      if (buffer.byteLength <= 10 * 1024 * 1024) {
        parts.push({
          inlineData: {
            mimeType: resolvedMime,
            data: buffer.toString('base64'),
          },
        });
      } else {
        const uploaded = await uploadLargeMediaToEngine(ai, buffer, resolvedMime, resolvedName);
        parts.push({ fileData: uploaded });
      }
    } else if (contentText) {
      parts.push({
        text: `\n[Attached file: ${resolvedName} (${resolvedMime})]\n\`\`\`\n${contentText.slice(0, 45000)}\n\`\`\`\n`,
      });
    }
  }

  parts.push({ text: prompt });
  return parts;
}

async function buildContents(ai: GoogleGenAI, payload: AIRequestPayload) {
  const contents: Array<{ role: 'user' | 'model'; parts: ContentPart[] }> = [];

  for (const msg of payload.history) {
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    });
  }

  contents.push({
    role: 'user',
    parts: await buildParts(ai, payload.userId, payload.prompt, payload.attachments),
  });

  return contents;
}

function mapThinkingLevel(level?: string): ThinkingLevel | undefined {
  if (level === 'LOW') return ThinkingLevel.LOW;
  if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
  if (level === 'HIGH') return ThinkingLevel.HIGH;
  return undefined;
}

export class ExclusiveAIEngine implements AIProvider {
  readonly name = 'exclusive-engine';

  isConfigured(): boolean {
    return Boolean(config.geminiApiKey);
  }

  private getClient(): GoogleGenAI {
    if (!config.geminiApiKey) {
      throw new Error('AI service credentials are not configured on the server.');
    }
    return new GoogleGenAI({
      apiKey: config.geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  async generate(payload: AIRequestPayload) {
    const ai = this.getClient();
    const model = normalizeModel(payload.model);
    const thinkingLevel = mapThinkingLevel(payload.thinkingLevel);

    const response = await ai.models.generateContent({
      model,
      contents: await buildContents(ai, payload),
      config: {
        systemInstruction: payload.systemInstruction,
        ...(payload.useSearchGrounding ? { tools: [{ googleSearch: {} }] } : {}),
        ...(thinkingLevel && model === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel } }
          : {}),
      },
    });

    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const citations: Array<{ title: string; uri: string }> = [];
    for (const ch of rawChunks) {
      if (ch.web?.uri) {
        citations.push({
          title: ch.web.title || ch.web.uri,
          uri: ch.web.uri,
        });
      }
    }

    const usageMeta = response.usageMetadata;
    return {
      text: response.text || '',
      citations,
      usage: {
        inputTokens: usageMeta?.promptTokenCount || 0,
        outputTokens: usageMeta?.candidatesTokenCount || 0,
      },
    };
  }

  async *stream(payload: AIRequestPayload): AsyncIterable<AIStreamEvent> {
    try {
      const ai = this.getClient();
      const model = normalizeModel(payload.model);
      const thinkingLevel = mapThinkingLevel(payload.thinkingLevel);

      const responseStream = await ai.models.generateContentStream({
        model,
        contents: await buildContents(ai, payload),
        config: {
          systemInstruction: payload.systemInstruction,
          ...(payload.useSearchGrounding ? { tools: [{ googleSearch: {} }] } : {}),
          ...(thinkingLevel && model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel } }
            : {}),
        },
      });

      const seenUris = new Set<string>();
      const citations: Array<{ title: string; uri: string }> = [];
      let inputTokens = 0;
      let outputTokens = 0;

      for await (const chunk of responseStream) {
        if (chunk.text) {
          yield { type: 'chunk', text: chunk.text };
        }
        const gChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (gChunks) {
          for (const gc of gChunks) {
            if (gc.web?.uri && !seenUris.has(gc.web.uri)) {
              seenUris.add(gc.web.uri);
              citations.push({ title: gc.web.title || gc.web.uri, uri: gc.web.uri });
            }
          }
        }
        if (chunk.usageMetadata) {
          inputTokens = chunk.usageMetadata.promptTokenCount || inputTokens;
          outputTokens = chunk.usageMetadata.candidatesTokenCount || outputTokens;
        }
      }

      if (citations.length > 0) {
        yield { type: 'citations', citations };
      }
      yield { type: 'usage', usage: { inputTokens, outputTokens } };
      yield { type: 'done' };
    } catch (err) {
      yield { type: 'error', error: sanitizeCustomerError(err) };
    }
  }
}

export const aiProvider: AIProvider = new ExclusiveAIEngine();
