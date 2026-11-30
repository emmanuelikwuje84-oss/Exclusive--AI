import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Send,
  Video,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AttachmentKind, ComposerAttachment } from '../types';

interface AttachmentComposerProps {
  prompt: string;
  onPromptChange: (val: string) => void;
  attachments: ComposerAttachment[];
  onAttachmentsChange: React.Dispatch<React.SetStateAction<ComposerAttachment[]>>;
  onSubmit: () => void;
  streaming: boolean;
  disabled?: boolean;
  openMenuTrigger?: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function inferKind(file: File): AttachmentKind {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov'].includes(ext)) return 'video';
  return 'file';
}

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  0: SpeechRecognitionAlternative;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const AttachmentComposer: React.FC<AttachmentComposerProps> = ({
  prompt,
  onPromptChange,
  attachments,
  onAttachmentsChange,
  onSubmit,
  streaming,
  disabled = false,
  openMenuTrigger = 0,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [listening, setListening] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const photosInputRef = useRef<HTMLInputElement | null>(null);
  const videosInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const recordVideoInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  useEffect(() => {
    if (openMenuTrigger > 0) {
      setMenuOpen(true);
    }
  }, [openMenuTrigger]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(180, textareaRef.current.scrollHeight)}px`;
  }, [prompt]);

  const queueFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList).slice(0, Math.max(0, 10 - attachments.length));
    for (const file of incoming) {
      const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const kind = inferKind(file);
      const localPreviewUrl =
        kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : undefined;

      const entry: ComposerAttachment = {
        clientId,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        kind,
        size: file.size,
        progress: 2,
        status: 'uploading',
        localPreviewUrl,
      };
      onAttachmentsChange((prev) => [...prev, entry]);

      void api.attachments
        .uploadWithProgress(file, (percent) => {
          onAttachmentsChange((prev) =>
            prev.map((item) =>
              item.clientId === clientId ? { ...item, progress: percent } : item
            )
          );
        })
        .then((uploaded) => {
          onAttachmentsChange((prev) =>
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
          onAttachmentsChange((prev) =>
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
    setMenuOpen(false);
  };

  const removeItem = (item: ComposerAttachment) => {
    if (item.localPreviewUrl) URL.revokeObjectURL(item.localPreviewUrl);
    if (item.id) {
      void api.attachments.delete(item.id).catch(() => undefined);
    }
    onAttachmentsChange((prev) => prev.filter((a) => a.clientId !== item.clientId));
  };

  const toggleVoiceInput = () => {
    if (!speechSupported) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.continuous = false;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (ev) => {
      const transcript = Array.from(ev.results)
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) {
        onPromptChange(prompt ? `${prompt} ${transcript}` : transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const anyUploading = attachments.some((a) => a.status === 'uploading');
  const hasReadyAttachments = attachments.some((a) => a.status === 'ready');
  const canSend =
    !streaming && !disabled && !anyUploading && (Boolean(prompt.trim()) || hasReadyAttachments);

  return (
    <div className="relative">
      {/* Hidden Real Inputs for Attachment Menu Options */}
      <input
        ref={photosInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          queueFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={videosInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          queueFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        accept=".pdf,.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.java,.kt,.rs,.go,.sql,.yaml,.yml,.xml,.html,.css,.doc,.docx"
        multiple
        className="hidden"
        onChange={(e) => {
          queueFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          queueFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={recordVideoInputRef}
        type="file"
        accept="video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          queueFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Floating Glass Attachment Menu */}
      {menuOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Add attachments"
          className="absolute bottom-full left-0 mb-3 w-64 rounded-2xl glass-floating p-2 space-y-1 z-30"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => photosInputRef.current?.click()}
            className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <ImageIcon className="w-4 h-4 text-[var(--accent-electric)] shrink-0" />
            <div className="min-w-0">
              <div>Photos</div>
              <div className="text-[11px] text-[var(--text-muted)]">Select one or more images</div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => videosInputRef.current?.click()}
            className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Film className="w-4 h-4 text-[var(--accent-violet)] shrink-0" />
            <div className="min-w-0">
              <div>Videos</div>
              <div className="text-[11px] text-[var(--text-muted)]">Upload clips up to 45 MB</div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => filesInputRef.current?.click()}
            className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[var(--accent-blue)] shrink-0" />
            <div className="min-w-0">
              <div>Files</div>
              <div className="text-[11px] text-[var(--text-muted)]">PDFs, documents, CSV, code</div>
            </div>
          </button>

          <div className="h-px bg-[var(--glass-border)] my-1" />

          <button
            type="button"
            role="menuitem"
            onClick={() => cameraInputRef.current?.click()}
            className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Camera className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
            <span>Camera</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => recordVideoInputRef.current?.click()}
            className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Video className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
            <span>Record Video</span>
          </button>
        </div>
      )}

      {/* Floating Glass Composer Card */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) onSubmit();
        }}
        className="glass-floating rounded-3xl p-3 space-y-2.5"
      >
        {/* Multi-Attachment Preview Strip */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2.5 pb-1">
            {attachments.map((att) => (
              <div
                key={att.clientId}
                className="relative group w-44 rounded-2xl glass-panel p-2 flex items-center gap-2.5"
              >
                <div className="w-11 h-11 rounded-xl overflow-hidden bg-black/25 flex items-center justify-center shrink-0">
                  {att.kind === 'image' && (att.localPreviewUrl || att.previewUrl) ? (
                    <img
                      src={att.localPreviewUrl || att.previewUrl}
                      alt={att.name}
                      className="w-full h-full object-cover"
                    />
                  ) : att.kind === 'video' && (att.localPreviewUrl || att.previewUrl) ? (
                    <video
                      src={att.localPreviewUrl || att.previewUrl}
                      className="w-full h-full object-cover"
                      muted
                    />
                  ) : (
                    <FileCode2 className="w-5 h-5 text-[var(--accent-electric)]" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                    {att.name}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                    <span>{formatBytes(att.size)}</span>
                    {att.status === 'ready' && (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    )}
                    {att.status === 'uploading' && <span>{att.progress}%</span>}
                  </div>
                  {att.status === 'uploading' && (
                    <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent-electric)] transition-all"
                        style={{ width: `${att.progress}%` }}
                      />
                    </div>
                  )}
                  {att.status === 'error' && (
                    <div className="text-[10px] text-red-400 truncate" title={att.error}>
                      {att.error || 'Rejected'}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => removeItem(att)}
                  aria-label={`Remove ${att.name}`}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#101A30] border border-[var(--glass-border)] flex items-center justify-center text-[var(--text-secondary)] hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="Add photos, videos, or files"
            aria-expanded={menuOpen}
            className="w-10 h-10 rounded-2xl glass-btn-secondary flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Plus className={`w-4 h-4 transition-transform ${menuOpen ? 'rotate-45' : ''}`} />
          </button>

          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (canSend) onSubmit();
              }
            }}
            rows={1}
            placeholder="Message EXCLUSIVE AI..."
            aria-label="Message EXCLUSIVE AI"
            className="flex-1 bg-transparent resize-none py-2 px-1 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none max-h-44 leading-relaxed"
          />

          {speechSupported && (
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={listening ? 'Stop voice input' : 'Voice input'}
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                listening
                  ? 'bg-red-500/20 border border-red-400/40 text-red-300'
                  : 'glass-btn-secondary text-[var(--text-secondary)]'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            className="w-10 h-10 rounded-2xl glass-btn-primary flex items-center justify-center shrink-0 disabled:opacity-45 cursor-pointer"
          >
            {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </div>
      </form>
    </div>
  );
};
