import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { config } from '../config.ts';
import type { AttachmentInput } from '../types.ts';

export interface AIRequestPayload {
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

function buildParts(prompt: string, attachments: AttachmentInput[] = []) {
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  for (const att of attachments) {
    if (att.base64Data && att.mimeType.startsWith('image/')) {
      parts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.base64Data,
        },
      });
    } else if (att.contentText) {
      parts.push({
        text: `\n[Attached file: ${att.name} (${att.mimeType})]\n\`\`\`\n${att.contentText.slice(0, 40000)}\n\`\`\`\n`,
      });
    }
  }

  parts.push({ text: prompt });
  return parts;
}

function buildContents(payload: AIRequestPayload) {
  const contents: Array<{
    role: 'user' | 'model';
    parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  }> = [];

  for (const msg of payload.history) {
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    });
  }

  contents.push({
    role: 'user',
    parts: buildParts(payload.prompt, payload.attachments),
  });

  return contents;
}

function mapThinkingLevel(level?: string): ThinkingLevel | undefined {
  if (level === 'LOW') return ThinkingLevel.LOW;
  if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
  if (level === 'HIGH') return ThinkingLevel.HIGH;
  return undefined;
}

export class GeminiAIProvider implements AIProvider {
  readonly name = 'gemini';

  isConfigured(): boolean {
    return Boolean(config.geminiApiKey);
  }

  private getClient(): GoogleGenAI {
    if (!config.geminiApiKey) {
      throw new Error('Gemini API key is not configured on the server.');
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
      contents: buildContents(payload),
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
        contents: buildContents(payload),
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
      const message = err instanceof Error ? err.message : 'Gemini streaming request failed';
      yield { type: 'error', error: message };
    }
  }
}

export const aiProvider: AIProvider = new GeminiAIProvider();
