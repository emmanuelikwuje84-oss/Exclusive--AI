import React, { useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import { api } from '../lib/api';

export const DocumentsPage: React.FC = () => {
  const [action, setAction] = useState<'draft' | 'edit' | 'summarize' | 'rewrite' | 'analyze'>('draft');
  const [instructions, setInstructions] = useState('');
  const [content, setContent] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.ai.documents(action, content, instructions);
      setResult(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document processing failed');
    } finally {
      setLoading(false);
    }
  };

  const exportFile = (ext: 'md' | 'txt') => {
    if (!result) return;
    const blob = new Blob([result], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `exclusive-document.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-bold">Documents</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Draft, edit, summarize, rewrite, and analyze structured documents with Markdown and text
          export.
        </p>
      </div>

      <form
        onSubmit={handleRun}
        className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4"
      >
        <div className="flex flex-wrap gap-2">
          {(['draft', 'edit', 'summarize', 'rewrite', 'analyze'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setAction(item)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                action === item
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="Optional tone, audience, or structure instructions..."
          className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm"
        />

        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={6}
          placeholder="Paste document text or describe the structured report you want to draft..."
          className="w-full p-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm"
        />

        <button
          type="submit"
          disabled={loading || !content.trim()}
          className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
          <span>{loading ? 'Processing...' : 'Run Document Workflow'}</span>
        </button>
      </form>

      {error && (
        <div className="p-4 rounded-xl border border-red-500/40 bg-red-500/10 text-sm text-red-400">
          {error}
        </div>
      )}

      {result && (
        <div className="p-6 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-[var(--border-hairline)]">
            <h2 className="font-display text-sm font-semibold">Output</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportFile('md')}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .md</span>
              </button>
              <button
                type="button"
                onClick={() => exportFile('txt')}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .txt</span>
              </button>
            </div>
          </div>
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{result}</div>
        </div>
      )}
    </div>
  );
};
