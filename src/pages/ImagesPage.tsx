import React, { useState } from 'react';
import { Image as ImageIcon, Loader2, UserPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

export const ImagesPage: React.FC = () => {
  const { user, configStatus, openAuthModal } = useAuth();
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
      setError(err instanceof Error ? err.message : 'Image generation could not be completed.');
    } finally {
      setLoading(false);
    }
  };

  if (user?.isGuest) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="p-8 rounded-3xl glass-floating text-center space-y-4">
          <ImageIcon className="w-8 h-8 text-[var(--accent-electric)] mx-auto" />
          <h1 className="font-display text-2xl font-bold">Image Studio</h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
            Create an EXCLUSIVE AI account or sign in to unlock image generation workflows.
          </p>
          <button
            type="button"
            onClick={openAuthModal}
            className="min-h-[42px] px-5 py-2.5 rounded-xl glass-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Sign In or Create Account</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">Image Studio</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Generate custom imagery from descriptive prompts inside EXCLUSIVE AI.
        </p>
      </div>

      {!configStatus?.imageProviderConfigured && (
        <div className="p-4 rounded-2xl glass-panel text-xs text-[var(--text-secondary)] space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">
            Image Generation Service Not Yet Enabled
          </div>
          <p>
            Configure <code className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)]">IMAGE_GEN_API_KEY</code>{' '}
            on the server environment to enable live image synthesis in this workspace.
          </p>
        </div>
      )}

      <form onSubmit={handleGenerate} className="p-5 sm:p-6 rounded-3xl glass-floating space-y-4">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={3}
          placeholder="Describe the image you want to create..."
          className="w-full p-3.5 rounded-2xl glass-input text-sm"
        />
        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          className="min-h-[42px] px-5 py-2 rounded-xl glass-btn-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
          <span>{loading ? 'Generating...' : 'Generate Image'}</span>
        </button>
      </form>

      {error && (
        <div className="p-4 rounded-2xl glass-panel border-amber-400/40 bg-amber-500/12 text-xs sm:text-sm text-amber-200">
          {error}
        </div>
      )}

      {imageUrl && (
        <div className="p-4 rounded-3xl glass-panel">
          <img src={imageUrl} alt={prompt} className="rounded-2xl max-w-full" />
        </div>
      )}
    </div>
  );
};
