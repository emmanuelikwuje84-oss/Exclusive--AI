import React, { useState } from 'react';
import { ExternalLink, Globe, Loader2 } from 'lucide-react';
import { MessageContent } from '../components/MessageContent';
import { api } from '../lib/api';

export const ResearchPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState<'brief' | 'comprehensive' | 'comparative'>('comprehensive');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState('');
  const [citations, setCitations] = useState<Array<{ title: string; uri: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.ai.research(query.trim(), depth);
      setReport(res.report || '');
      setCitations(Array.isArray(res?.citations) ? res.citations : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research request could not be completed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">Research</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Investigate complex topics with live source retrieval and structured EXCLUSIVE AI
          synthesis.
        </p>
      </div>

      <form onSubmit={handleResearch} className="p-5 sm:p-6 rounded-3xl glass-floating space-y-4">
        <textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          rows={3}
          placeholder="Enter a research question to investigate, compare, and summarize..."
          className="w-full p-3.5 rounded-2xl glass-input text-sm"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {(['brief', 'comprehensive', 'comparative'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDepth(mode)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-medium capitalize cursor-pointer transition-all ${
                  depth === mode ? 'glass-btn-primary' : 'glass-btn-secondary'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="min-h-[42px] px-5 py-2 rounded-xl glass-btn-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
            <span>{loading ? 'Researching...' : 'Run Research'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-2xl glass-panel border-red-400/40 bg-red-500/12 text-xs sm:text-sm text-red-200">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-5">
          <div className="p-6 rounded-3xl glass-panel">
            <MessageContent content={report} />
          </div>

          <div className="p-5 rounded-3xl glass-panel space-y-3">
            <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
              Verified Sources ({citations.length})
            </h2>
            {citations.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No external web references were returned for this query.
              </p>
            ) : (
              <ul className="space-y-2">
                {citations.map((c, idx) => (
                  <li key={`${c.uri}-${idx}`}>
                    <a
                      href={c.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[var(--accent-electric)] hover:underline inline-flex items-center gap-1.5 break-all"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span>{c.title}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
