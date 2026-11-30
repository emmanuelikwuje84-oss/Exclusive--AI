import React, { useState } from 'react';
import { ExternalLink, Globe, Loader2 } from 'lucide-react';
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
      setReport(res.report);
      setCitations(res.citations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-bold">Grounded Research</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Breaks down complex questions using Gemini with live Google Search grounding. Only
          verified search sources are listed below.
        </p>
      </div>

      <form
        onSubmit={handleResearch}
        className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4"
      >
        <textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          rows={3}
          placeholder="Enter a research question to investigate, compare, and summarize..."
          className="w-full p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)]"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {(['brief', 'comprehensive', 'comparative'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDepth(mode)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                  depth === mode
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
            <span>{loading ? 'Researching...' : 'Run Grounded Research'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-xl border border-red-500/40 bg-red-500/10 text-sm text-red-400">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] whitespace-pre-wrap text-sm leading-relaxed">
            {report}
          </div>

          <div className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3">
            <h2 className="font-display text-sm font-semibold">
              Verified Sources ({citations.length})
            </h2>
            {citations.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No external web grounding links were returned for this query.
              </p>
            ) : (
              <ul className="space-y-2">
                {citations.map((c, idx) => (
                  <li key={`${c.uri}-${idx}`}>
                    <a
                      href={c.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[var(--accent-blue)] hover:underline inline-flex items-center gap-1.5 break-all"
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
