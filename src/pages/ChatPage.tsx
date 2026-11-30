import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AttachmentPayload, ChatMessage, Conversation } from '../types';

export const ChatPage: React.FC = () => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('gemini-4-hydrogen');
  const [attachments, setAttachments] = useState<AttachmentPayload[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadConversations = async (q?: string) => {
    try {
      const res = await api.ai.listConversations(q);
      setConversations(res.conversations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversations');
    }
  };

  useEffect(() => {
    void loadConversations(searchQuery);
  }, [searchQuery]);

  const selectConversation = async (id: string) => {
    setError(null);
    setActiveId(id);
    try {
      const res = await api.ai.getConversation(id);
      setMessages(res.messages);
      setModel(res.conversation.model);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages');
    }
  };

  const handleNewChat = () => {
    setActiveId(null);
    setMessages([]);
    setAttachments([]);
    setStreamingText('');
    setError(null);
  };

  const handleDelete = async (id: string) => {
    await api.ai.deleteConversation(id);
    if (activeId === id) handleNewChat();
    await loadConversations(searchQuery);
  };

  const handleRenameSubmit = async (id: string) => {
    if (!renameText.trim()) return;
    await api.ai.renameConversation(id, renameText.trim());
    setRenamingId(null);
    await loadConversations(searchQuery);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    const next: AttachmentPayload[] = [];
    for (const file of files.slice(0, 4)) {
      if (file.size > 4 * 1024 * 1024) {
        setError(`"${file.name}" exceeds the 4 MB attachment limit.`);
        continue;
      }
      if (file.type.startsWith('image/')) {
        const base64 = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || '');
            resolve(result.split(',')[1] || '');
          };
          reader.readAsDataURL(file);
        });
        next.push({ name: file.name, mimeType: file.type, size: file.size, base64Data: base64 });
      } else {
        const text = await file.text();
        next.push({
          name: file.name,
          mimeType: file.type || 'text/plain',
          size: file.size,
          contentText: text,
        });
      }
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 4));
    e.target.value = '';
  };

  const runStream = async (opts: {
    text: string;
    regenerateFromMessageId?: string;
    editedMessageContent?: string;
  }) => {
    setError(null);
    setIsStreaming(true);
    setStreamingText('');

    let targetConversationId = activeId || undefined;
    const optimisticAttachments = opts.regenerateFromMessageId ? [] : attachments;

    if (!opts.regenerateFromMessageId) {
      const tempUserMsg: ChatMessage = {
        id: `temp-${Date.now()}`,
        conversationId: targetConversationId || 'pending',
        role: 'user',
        content: opts.text,
        provider: 'user',
        attachments: optimisticAttachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          size: a.size,
        })),
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tempUserMsg]);
      setPrompt('');
      setAttachments([]);
    }

    try {
      await api.ai.streamChat(
        {
          conversationId: targetConversationId,
          prompt: opts.text,
          model,
          attachments: optimisticAttachments,
          regenerateFromMessageId: opts.regenerateFromMessageId,
          editedMessageContent: opts.editedMessageContent,
        },
        (ev) => {
          if (ev.type === 'meta' && ev.conversationId) {
            targetConversationId = ev.conversationId;
            setActiveId(ev.conversationId);
          } else if (ev.type === 'chunk' && ev.text) {
            setStreamingText((prev) => prev + ev.text);
          } else if (ev.type === 'error') {
            setError(ev.error || 'Streaming error');
          } else if (ev.type === 'done' && targetConversationId) {
            setStreamingText('');
          }
        }
      );

      if (targetConversationId) {
        const res = await api.ai.getConversation(targetConversationId);
        setMessages(res.messages);
        await loadConversations(searchQuery);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setIsStreaming(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isStreaming) return;
    void runStream({ text: prompt.trim() });
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="h-full flex flex-col lg:flex-row min-h-0">
      {/* Conversation History Rail */}
      <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col max-h-60 lg:max-h-none">
        <div className="p-3 border-b border-[var(--border-hairline)] space-y-2">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Conversation</span>
          </button>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search conversations..."
              className="w-full min-h-[36px] pl-9 pr-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.length === 0 ? (
            <div className="p-4 text-xs text-[var(--text-muted)]">
              No saved conversations yet. Start typing to begin.
            </div>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group rounded-lg px-3 py-2 flex items-center justify-between gap-2 ${
                  activeId === conv.id
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {renamingId === conv.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleRenameSubmit(conv.id);
                    }}
                    className="flex-1 flex items-center gap-1"
                  >
                    <input
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      autoFocus
                      className="w-full px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                    />
                    <button type="submit" className="text-xs px-2 py-1 cursor-pointer">
                      Save
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void selectConversation(conv.id)}
                      className="flex-1 text-left text-xs font-medium truncate cursor-pointer min-h-[32px]"
                    >
                      {conv.title}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label="Rename conversation"
                        onClick={() => {
                          setRenamingId(conv.id);
                          setRenameText(conv.title);
                        }}
                        className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete conversation"
                        onClick={() => void handleDelete(conv.id)}
                        className="p-1.5 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Pane */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-4">
          <div className="text-xs text-[var(--text-muted)]">
            Provider: Gemini · {messages.length} messages
          </div>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            aria-label="Select AI model"
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
          >
            <option value="gemini-4-hydrogen">gemini-4-hydrogen (Balanced)</option>
            <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Fast)</option>
          </select>
        </div>

        <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6">
          {messages.length === 0 && !streamingText && (
            <div className="max-w-xl mx-auto py-12 space-y-3 text-center">
              <h2 className="font-display text-xl font-semibold">Ask EXCLUSIVE AI anything</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Attach code, documents, or images. Responses stream live from the server-side
                Gemini provider.
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`max-w-3xl mx-auto rounded-xl p-4 border border-[var(--border-hairline)] ${
                msg.role === 'user' ? 'bg-[var(--bg-subtle)]' : 'bg-[var(--bg-surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2 text-xs text-[var(--text-muted)]">
                <span className="font-medium text-[var(--text-secondary)]">
                  {msg.role === 'user' ? 'You' : 'EXCLUSIVE AI'}
                </span>
                <div className="flex items-center gap-2">
                  {msg.role === 'user' && !isStreaming && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(msg.id);
                        setEditingText(msg.content);
                      }}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                  )}
                  {msg.role === 'assistant' && !isStreaming && (
                    <button
                      type="button"
                      onClick={() => {
                        const prevUser = [...messages]
                          .reverse()
                          .find((m) => m.role === 'user' && m.createdAt <= msg.createdAt);
                        if (prevUser) {
                          void runStream({
                            text: prevUser.content,
                            regenerateFromMessageId: msg.id,
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Regenerate</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopy(msg.id, msg.content)}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {editingId === msg.id ? (
                <div className="space-y-2">
                  <textarea
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    rows={3}
                    className="w-full p-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)]"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const text = editingText.trim();
                        setEditingId(null);
                        if (text) {
                          void runStream({
                            text,
                            regenerateFromMessageId: msg.id,
                            editedMessageContent: text,
                          });
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-xs font-medium cursor-pointer"
                    >
                      Save & Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-sm leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                  {msg.content}
                </div>
              )}

              {msg.attachments && msg.attachments.length > 0 && (
                <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                  Attachments: {msg.attachments.map((a) => a.name).join(' · ')}
                </div>
              )}
            </div>
          ))}

          {streamingText && (
            <div className="max-w-3xl mx-auto rounded-xl p-4 border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                EXCLUSIVE AI
              </div>
              <div className="text-sm leading-relaxed whitespace-pre-wrap">{streamingText}</div>
            </div>
          )}

          {error && (
            <div className="max-w-3xl mx-auto p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-400">
              {error}
            </div>
          )}
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        >
          <div className="max-w-3xl mx-auto space-y-2">
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.name}-${idx}`}
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs"
                  >
                    <span className="truncate max-w-[160px]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Remove attachment"
                      className="cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach files or images"
                className="min-h-[44px] min-w-[44px] rounded-lg border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (prompt.trim() && !isStreaming) void runStream({ text: prompt.trim() });
                  }
                }}
                rows={2}
                placeholder="Ask a question, paste code, or attach a file/image..."
                className="flex-1 min-h-[44px] max-h-40 px-3.5 py-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] resize-y"
              />
              <button
                type="submit"
                disabled={isStreaming || !prompt.trim()}
                className="min-h-[44px] px-4 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>{isStreaming ? 'Streaming' : 'Send'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
