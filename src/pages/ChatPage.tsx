import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Code2,
  Copy,
  Edit3,
  ExternalLink,
  FileSearch,
  Globe,
  PenTool,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { AttachmentComposer } from '../components/AttachmentComposer';
import { ExclusiveLogo } from '../components/ExclusiveLogo';
import { MessageContent } from '../components/MessageContent';
import { useAuth } from '../contexts/AuthContext';
import { useChat } from '../contexts/ChatContext';
import { api } from '../lib/api';
import type { ChatMessage, ComposerAttachment } from '../types';

const SUGGESTION_CARDS: Array<{
  title: string;
  subtitle: string;
  prompt: string;
  action?: 'attach';
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    title: 'Learn something new',
    subtitle: 'Clear explanations with real examples',
    prompt: 'Teach me how distributed database consensus works using simple real-world analogies.',
    icon: BookOpen,
  },
  {
    title: 'Write and create',
    subtitle: 'Draft emails, essays, and clear copy',
    prompt: 'Draft a crisp executive summary launching a new digital workspace platform.',
    icon: PenTool,
  },
  {
    title: 'Research a topic',
    subtitle: 'Compare perspectives and key findings',
    prompt: 'Compare modern cross-platform desktop and mobile application architectures.',
    icon: Globe,
  },
  {
    title: 'Build something',
    subtitle: 'Architect systems and write clean code',
    prompt: 'Design a clean, well-tested REST API structure for a multi-user workspace app.',
    icon: Code2,
  },
  {
    title: 'Analyze a file',
    subtitle: 'Inspect photos, videos, PDFs, or code',
    prompt: 'Analyze the attached file and summarize its key structure, details, and action items.',
    action: 'attach',
    icon: FileSearch,
  },
];

export const ChatPage: React.FC = () => {
  const {
    user,
    preferences,
    guestMessages,
    setGuestMessages,
    clearGuestConversation,
    openAuthModal,
  } = useAuth();
  const {
    activeConversationId,
    selectConversation,
    refreshConversations,
    startNewChat,
    prefillPrompt,
    setPrefillPrompt,
  } = useChat();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingCitations, setStreamingCitations] = useState<Array<{ title: string; uri: string }>>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [openMenuTrigger, setOpenMenuTrigger] = useState(0);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; name: string } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);

  const displayedMessages = user?.isGuest ? guestMessages : messages;

  useEffect(() => {
    if (prefillPrompt) {
      setPrompt(prefillPrompt);
      setPrefillPrompt('');
    }
  }, [prefillPrompt, setPrefillPrompt]);

  useEffect(() => {
    if (user?.isGuest) {
      setMessages([]);
      return;
    }
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    setLoadingThread(true);
    void api.ai
      .getConversation(activeConversationId)
      .then((res) => {
        setMessages(Array.isArray(res?.messages) ? res.messages : []);
      })
      .catch(() => {
        setMessages([]);
      })
      .finally(() => {
        setLoadingThread(false);
      });
  }, [activeConversationId, user?.isGuest]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [displayedMessages.length, streamingText]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUpRef.current = distanceFromBottom > 120;
  };

  const sendPrompt = async (
    overridePrompt?: string,
    options?: { regenerateFromMessageId?: string; editedMessageContent?: string }
  ) => {
    const textToSend = (overridePrompt !== undefined ? overridePrompt : prompt).trim();
    const readyAtts = attachments.filter((a) => a.status === 'ready' && a.id);
    if ((!textToSend && readyAtts.length === 0) || streaming) return;

    setError(null);
    setLastFailedPrompt(null);
    userScrolledUpRef.current = false;
    setStreaming(true);
    setStreamingText('');
    setStreamingCitations([]);

    const attachmentRefs = readyAtts.map((a) => ({
      id: a.id!,
      name: a.name,
      mimeType: a.mimeType,
      kind: a.kind,
      size: a.size,
      previewUrl: a.previewUrl || a.localPreviewUrl,
    }));

    const clientRequestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

    if (user?.isGuest) {
      const priorHistory = options?.regenerateFromMessageId
        ? guestMessages.slice(
            0,
            Math.max(
              0,
              guestMessages.findIndex((m) => m.id === options.regenerateFromMessageId)
            )
          )
        : guestMessages;

      const userMsg: ChatMessage = {
        id: `guest-u-${clientRequestId}`,
        conversationId: 'guest-session',
        role: 'user',
        content: textToSend || 'Analyze attached media',
        attachments: attachmentRefs,
        createdAt: new Date().toISOString(),
      };

      if (!options?.regenerateFromMessageId) {
        setGuestMessages([...priorHistory, userMsg]);
        if (overridePrompt === undefined) {
          setPrompt('');
          setAttachments([]);
        }
      }

      try {
        let finalReply = '';
        let finalCitations: Array<{ title: string; uri: string }> = [];

        await api.ai.streamChat(
          {
            isGuest: true,
            prompt: textToSend || 'Analyze the attached items.',
            history: priorHistory
              .filter((m): m is ChatMessage & { role: 'user' | 'assistant' } =>
                m.role === 'user' || m.role === 'assistant'
              )
              .map((m) => ({ role: m.role, content: m.content })),
            attachments: readyAtts.map((a) => ({
              id: a.id,
              name: a.name,
              mimeType: a.mimeType,
              kind: a.kind,
              size: a.size,
            })),
            responseStyle: preferences?.responseStyle || 'balanced',
          },
          (ev) => {
            if (ev.type === 'chunk' && ev.text) {
              finalReply += ev.text;
              setStreamingText((prev) => prev + ev.text);
            } else if (ev.type === 'citations' && ev.citations) {
              finalCitations = ev.citations;
              setStreamingCitations(ev.citations);
            } else if (ev.type === 'done' && ev.content) {
              finalReply = ev.content;
            } else if (ev.type === 'error') {
              throw new Error(ev.error || 'Unable to generate a response right now.');
            }
          }
        );

        const assistantMsg: ChatMessage = {
          id: `guest-a-${Date.now()}`,
          conversationId: 'guest-session',
          role: 'assistant',
          content: finalReply,
          citations: finalCitations,
          createdAt: new Date().toISOString(),
        };

        setGuestMessages((prev) => {
          const base = options?.regenerateFromMessageId
            ? prev.slice(
                0,
                Math.max(
                  0,
                  prev.findIndex((m) => m.id === options.regenerateFromMessageId)
                )
              )
            : prev;
          return [...base, assistantMsg];
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send message right now.');
        setLastFailedPrompt(textToSend);
      } finally {
        setStreaming(false);
        setStreamingText('');
      }
      return;
    }

    // Registered User Persistent Path
    const optimisticUser: ChatMessage = {
      id: `temp-${clientRequestId}`,
      conversationId: activeConversationId || 'pending',
      role: 'user',
      content: textToSend || 'Analyze attached media',
      attachments: attachmentRefs,
      createdAt: new Date().toISOString(),
    };

    if (!options?.regenerateFromMessageId) {
      setMessages((prev) => [...prev, optimisticUser]);
      if (overridePrompt === undefined) {
        setPrompt('');
        setAttachments([]);
      }
    }

    let resolvedConvId = activeConversationId;
    try {
      await api.ai.streamChat(
        {
          isGuest: false,
          conversationId: activeConversationId || undefined,
          prompt: textToSend || 'Analyze the attached items.',
          attachments: readyAtts.map((a) => ({
            id: a.id,
            name: a.name,
            mimeType: a.mimeType,
            kind: a.kind,
            size: a.size,
          })),
          regenerateFromMessageId: options?.regenerateFromMessageId,
          editedMessageContent: options?.editedMessageContent,
          clientRequestId,
          responseStyle: preferences?.responseStyle || 'balanced',
        },
        (ev) => {
          if (ev.type === 'meta' && ev.conversationId) {
            resolvedConvId = ev.conversationId;
            selectConversation(ev.conversationId);
          } else if (ev.type === 'chunk' && ev.text) {
            setStreamingText((prev) => prev + ev.text);
          } else if (ev.type === 'citations' && ev.citations) {
            setStreamingCitations(ev.citations);
          } else if (ev.type === 'error') {
            throw new Error(ev.error || 'Unable to generate a response right now.');
          }
        }
      );

      if (resolvedConvId) {
        const refreshed = await api.ai.getConversation(resolvedConvId);
        setMessages(Array.isArray(refreshed?.messages) ? refreshed.messages : []);
      }
      await refreshConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message right now.');
      setLastFailedPrompt(textToSend);
    } finally {
      setStreaming(false);
      setStreamingText('');
    }
  };

  const handleRegenerate = async (assistantMessage: ChatMessage) => {
    const idx = displayedMessages.findIndex((m) => m.id === assistantMessage.id);
    if (idx <= 0) return;
    const prevUser = [...displayedMessages.slice(0, idx)].reverse().find((m) => m.role === 'user');
    if (!prevUser) return;
    await sendPrompt(prevUser.content, { regenerateFromMessageId: assistantMessage.id });
  };

  const handleSaveEdit = async (msg: ChatMessage) => {
    if (!editingText.trim()) return;
    const idx = displayedMessages.findIndex((m) => m.id === msg.id);
    const nextAssistant = displayedMessages.slice(idx + 1).find((m) => m.role === 'assistant');
    const updated = editingText.trim();
    setEditingMsgId(null);
    setEditingText('');
    await sendPrompt(updated, {
      regenerateFromMessageId: nextAssistant?.id || msg.id,
      editedMessageContent: updated,
    });
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (user?.isGuest) {
      setGuestMessages((prev) => prev.filter((m) => m.id !== msg.id));
      return;
    }
    if (!activeConversationId) return;
    await api.ai.deleteMessage(activeConversationId, msg.id);
    setMessages((prev) => prev.filter((m) => m.id !== msg.id));
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleDropFiles = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingOver(false);
    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;
    // Dispatch through hidden input equivalent by queuing programmatically
    const incoming = Array.from(files).slice(0, Math.max(0, 10 - attachments.length));
    for (const file of incoming) {
      const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const kind: ComposerAttachment['kind'] = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
        ? 'video'
        : 'file';
      const localPreviewUrl =
        kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : undefined;
      setAttachments((prev) => [
        ...prev,
        {
          clientId,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          kind,
          size: file.size,
          progress: 2,
          status: 'uploading',
          localPreviewUrl,
        },
      ]);
      void api.attachments
        .uploadWithProgress(file, (percent) => {
          setAttachments((prev) =>
            prev.map((item) => (item.clientId === clientId ? { ...item, progress: percent } : item))
          );
        })
        .then((uploaded) => {
          setAttachments((prev) =>
            prev.map((item) =>
              item.clientId === clientId
                ? {
                    ...item,
                    id: uploaded.id,
                    kind: uploaded.kind,
                    mimeType: uploaded.mimeType,
                    previewUrl: uploaded.previewUrl,
                    progress: 100,
                    status: 'ready',
                  }
                : item
            )
          );
        })
        .catch((err) => {
          setAttachments((prev) =>
            prev.map((item) =>
              item.clientId === clientId
                ? {
                    ...item,
                    status: 'error',
                    error: err instanceof Error ? err.message : 'Upload failed',
                  }
                : item
            )
          );
        });
    }
  };

  return (
    <div
      className="h-full flex flex-col relative"
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingOver(false);
      }}
      onDrop={handleDropFiles}
    >
      {/* Drag Overlay */}
      {draggingOver && (
        <div className="absolute inset-4 z-40 rounded-3xl border-2 border-dashed border-[var(--accent-electric)] bg-[var(--glass-floating)] flex flex-col items-center justify-center gap-3 pointer-events-none">
          <Upload className="w-8 h-8 text-[var(--accent-electric)]" />
          <div className="font-display text-base font-semibold">Drop photos, videos, or files</div>
          <div className="text-xs text-[var(--text-secondary)]">
            Up to 10 attachments supported per message
          </div>
        </div>
      )}

      {/* Clean Minimal Top Header — EXCLUSIVE AI Only */}
      <header className="h-14 px-4 sm:px-6 border-b border-[var(--glass-border)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-display text-base font-bold tracking-tight text-[var(--text-primary)] truncate">
            EXCLUSIVE AI
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {user?.isGuest && (
            <button
              type="button"
              onClick={openAuthModal}
              className="min-h-[34px] px-3 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-[var(--accent-electric)]" />
              <span>Sign In</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (user?.isGuest) clearGuestConversation();
              else startNewChat();
            }}
            className="min-h-[34px] px-3 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Chat</span>
          </button>
        </div>
      </header>

      {/* Guest Privacy Notice */}
      {user?.isGuest && (
        <div className="px-4 sm:px-6 py-2 border-b border-[var(--glass-border)] bg-[rgba(52,120,246,0.08)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">
            Guest session: Conversations are temporary and are not saved to an account.
          </span>
          {guestMessages.length > 0 && (
            <button
              type="button"
              onClick={clearGuestConversation}
              className="text-[var(--accent-electric)] hover:underline font-medium cursor-pointer"
            >
              Clear temporary chat
            </button>
          )}
        </div>
      )}

      {/* Messages / Empty State */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-6"
      >
        <div className="max-w-3xl mx-auto space-y-6">
          {loadingThread ? (
            <div className="space-y-4 pt-6">
              <div className="h-16 rounded-2xl glass-panel animate-pulse" />
              <div className="h-24 rounded-2xl glass-panel animate-pulse" />
            </div>
          ) : displayedMessages.length === 0 && !streaming ? (
            <div className="pt-6 sm:pt-12 pb-6 space-y-8">
              <div className="text-center space-y-3 max-w-xl mx-auto">
                <div className="flex justify-center">
                  <ExclusiveLogo />
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                  What would you like to explore today?
                </h1>
                <p className="text-sm text-[var(--text-secondary)]">
                  Ask anything. Create anything. Discover more.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {SUGGESTION_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      onClick={() => {
                        if (card.action === 'attach') {
                          setPrompt(card.prompt);
                          setOpenMenuTrigger((n) => n + 1);
                        } else {
                          void sendPrompt(card.prompt);
                        }
                      }}
                      className="text-left p-4 rounded-2xl glass-panel hover:border-[var(--glass-border-strong)] transition-all space-y-2 cursor-pointer group"
                    >
                      <Icon className="w-4 h-4 text-[var(--accent-electric)]" />
                      <div className="font-display text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-electric)] transition-colors">
                        {card.title}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {card.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {displayedMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-3xl px-4 py-3.5 space-y-3 ${
                      msg.role === 'user'
                        ? 'glass-panel border-[var(--glass-border-strong)] bg-[rgba(52,120,246,0.16)]'
                        : 'glass-panel'
                    }`}
                  >
                    {/* Render Message Attachments */}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2.5">
                        {msg.attachments.map((att, idx) => (
                          <div
                            key={`${att.name}-${idx}`}
                            className="rounded-2xl overflow-hidden border border-[var(--glass-border)] bg-black/25 max-w-xs"
                          >
                            {att.kind === 'image' && att.previewUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxImage({ src: att.previewUrl!, name: att.name })
                                }
                                className="block cursor-pointer"
                              >
                                <img
                                  src={att.previewUrl}
                                  alt={att.name}
                                  className="max-h-56 w-auto object-cover"
                                />
                              </button>
                            ) : att.kind === 'video' && att.previewUrl ? (
                              <video
                                src={att.previewUrl}
                                controls
                                preload="metadata"
                                className="max-h-60 w-full rounded-xl"
                              />
                            ) : (
                              <div className="px-3 py-2 text-xs text-[var(--text-secondary)] font-mono">
                                {att.name}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Message Body / Inline Edit */}
                    {editingMsgId === msg.id ? (
                      <div className="space-y-2 min-w-[240px]">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          rows={3}
                          className="w-full p-2.5 rounded-xl glass-input text-sm"
                        />
                        <div className="flex items-center gap-2 justify-end">
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(msg)}
                            className="px-3 py-1.5 rounded-xl glass-btn-primary text-xs font-medium cursor-pointer"
                          >
                            Save & Resend
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingMsgId(null)}
                            className="px-3 py-1.5 rounded-xl glass-btn-secondary text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <MessageContent content={msg.content} />
                    )}

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="pt-2 border-t border-[var(--glass-border)] flex flex-wrap gap-2">
                        {msg.citations.map((c, idx) => (
                          <a
                            key={`${c.uri}-${idx}`}
                            href={c.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-[var(--accent-electric)] hover:underline inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span className="truncate max-w-[200px]">{c.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Subtle Message Controls + Timestamp */}
                  <div className="flex items-center gap-3 px-2 pt-1.5 text-[11px] text-[var(--text-muted)]">
                    <span className="tabular-nums">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copiedId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    {msg.role === 'user' && !user?.isGuest && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(msg.id);
                          setEditingText(msg.content);
                        }}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    )}
                    {msg.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => void handleRegenerate(msg)}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Regenerate</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteMessage(msg)}
                      className="inline-flex items-center gap-1 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              ))}

              {/* Active Streaming Bubble / Typing Indicator */}
              {streaming && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[90%] sm:max-w-[82%] rounded-3xl px-4 py-3.5 glass-panel space-y-2">
                    {streamingText ? (
                      <MessageContent content={streamingText} />
                    ) : (
                      <div className="flex items-center gap-1.5 py-1">
                        <span className="w-2 h-2 rounded-full bg-[var(--accent-electric)] animate-bounce" />
                        <span
                          className="w-2 h-2 rounded-full bg-[var(--accent-electric)] animate-bounce"
                          style={{ animationDelay: '120ms' }}
                        />
                        <span
                          className="w-2 h-2 rounded-full bg-[var(--accent-electric)] animate-bounce"
                          style={{ animationDelay: '240ms' }}
                        />
                      </div>
                    )}
                    {streamingCitations.length > 0 && (
                      <div className="pt-2 border-t border-[var(--glass-border)] flex flex-wrap gap-2">
                        {streamingCitations.map((c, idx) => (
                          <a
                            key={`${c.uri}-${idx}`}
                            href={c.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-[var(--accent-electric)] hover:underline inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>{c.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {error && (
            <div className="p-4 rounded-2xl glass-panel border-red-400/35 bg-red-500/12 flex flex-wrap items-center justify-between gap-3 text-xs text-red-200">
              <span>{error}</span>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void sendPrompt(lastFailedPrompt)}
                  className="px-3 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating Composer Dock */}
      <div className="px-4 sm:px-6 pb-4 pt-2 shrink-0">
        <div className="max-w-3xl mx-auto">
          <AttachmentComposer
            prompt={prompt}
            onPromptChange={setPrompt}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            onSubmit={() => void sendPrompt()}
            streaming={streaming}
            openMenuTrigger={openMenuTrigger}
          />
        </div>
      </div>

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Close image preview"
              className="absolute -top-3 -right-3 w-9 h-9 rounded-full glass-floating flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxImage.src}
              alt={lightboxImage.name}
              className="max-h-[85vh] max-w-full rounded-2xl border border-[var(--glass-border)]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
