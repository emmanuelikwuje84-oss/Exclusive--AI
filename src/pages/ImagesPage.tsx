import React, { useState } from 'react';
import { Image as ImageIcon, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

export const ImagesPage: React.FC = () => {
  const { configStatus } = useAuth();
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.ai.generateImage(prompt.trim());
      if (res.imageUrl) setImageUrl(res.imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
      <div className="space-y-2">
        <h1 className="font-display text-2xl font-bold">Image Studio</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Dedicated image-generation provider layer, cleanly separated from text models.
        </p>
      </div>

      {!configStatus?.imageProviderConfigured && (
        <div className="p-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">
            Image Generation Provider Required
          </div>
          <p>
            Gemini text generation models do not generate image files directly. Configure{' '}
            <code className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)]">IMAGE_GEN_API_KEY</code>{' '}
            or a dedicated Imagen / image provider key in Settings &rarr; Secrets to enable live
            image synthesis.
          </p>
        </div>
      )}

      <form
        onSubmit={handleGenerate}
        className="p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-4"
      >
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          placeholder="Describe the image you want to generate..."
          className="w-full p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-sm"
        />
        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
          <span>{loading ? 'Generating...' : 'Generate Image'}</span>
        </button>
      </form>

      {error && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-sm text-amber-400">
          {error}
        </div>
      )}

      {imageUrl && (
        <div className="p-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <img src={imageUrl} alt={prompt} className="rounded-lg max-w-full" />
        </div>
      )}
    </div>
  );
};
