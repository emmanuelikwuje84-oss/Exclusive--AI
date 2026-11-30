import React, { useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import { MessageContent } from '../components/MessageContent';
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
      setError(err instanceof Error ? err.message : 'Document processing could not be completed.');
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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">Documents</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Draft, edit, summarize, rewrite, and analyze structured documents with Markdown and text
          export.
        </p>
      </div>

      <form onSubmit={handleRun} className="p-5 sm:p-6 rounded-3xl glass-floating space-y-4">
        <div className="flex flex-wrap gap-2">
          {(['draft', 'edit', 'summarize', 'rewrite', 'analyze'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setAction(item)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-medium capitalize cursor-pointer transition-all ${
                action === item ? 'glass-btn-primary' : 'glass-btn-secondary'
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
          className="w-full min-h-[42px] px-3.5 rounded-2xl glass-input text-sm"
        />

        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={6}
          placeholder="Paste document text or describe the structured report you want to draft..."
          className="w-full p-3.5 rounded-2xl glass-input text-sm"
        />

        <button
          type="submit"
          disabled={loading || !content.trim()}
          className="min-h-[42px] px-5 py-2 rounded-xl glass-btn-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
          <span>{loading ? 'Processing...' : 'Run Document Workflow'}</span>
        </button>
      </form>

      {error && (
        <div className="p-4 rounded-2xl glass-panel border-red-400/40 bg-red-500/12 text-xs sm:text-sm text-red-200">
          {error}
        </div>
      )}

      {result && (
        <div className="p-6 rounded-3xl glass-panel space-y-4">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-[var(--glass-border)]">
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">Output</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportFile('md')}
                className="min-h-[36px] px-3 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .md</span>
              </button>
              <button
                type="button"
                onClick={() => exportFile('txt')}
                className="min-h-[36px] px-3 py-1.5 rounded-xl glass-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .txt</span>
              </button>
            </div>
          </div>
          <MessageContent content={result} />
        </div>
      )}
    </div>
  );
};
