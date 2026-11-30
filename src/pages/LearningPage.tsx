import React, { useState } from 'react';
import { BookOpen, Loader2 } from 'lucide-react';
import { api } from '../lib/api';

export const LearningPage: React.FC = () => {
  const [topic, setTopic] = useState('');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [mode, setMode] = useState<'explain' | 'exercises' | 'review'>('explain');
  const [studentAnswer, setStudentAnswer] = useState('');
  const [output, setOutput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.ai.learning(topic, level, mode, studentAnswer);
      setOutput(res.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Learning request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-bold">Learning Studio</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Step-by-step concept breakdowns, worked examples, practice exercises, and answer review
          adapted to your level.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4"
      >
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Topic (e.g., PostgreSQL B-tree indexes, Linear Algebra eigenvalues, Python async/await)..."
          className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm"
        />

        <div className="flex flex-wrap gap-4 justify-between">
          <div className="flex items-center gap-2">
            {(['beginner', 'intermediate', 'advanced'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevel(lvl)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                  level === lvl
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {(['explain', 'exercises', 'review'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                  mode === m
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {mode === 'review' && (
          <textarea
            value={studentAnswer}
            onChange={(e) => setStudentAnswer(e.target.value)}
            rows={4}
            placeholder="Paste your exercise solution or reasoning here for detailed feedback..."
            className="w-full p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm"
          />
        )}

        <button
          type="submit"
          disabled={loading || !topic.trim()}
          className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />}
          <span>{loading ? 'Generating lesson...' : 'Start Learning Session'}</span>
        </button>
      </form>

      {error && (
        <div className="p-4 rounded-xl border border-red-500/40 bg-red-500/10 text-sm text-red-400">
          {error}
        </div>
      )}

      {output && (
        <div className="p-6 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] whitespace-pre-wrap text-sm leading-relaxed">
          {output}
        </div>
      )}
    </div>
  );
};
