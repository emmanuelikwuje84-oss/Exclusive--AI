import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Code2,
  FileText,
  FolderGit2,
  Globe,
  Image as ImageIcon,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { NavSection } from '../types';

interface HomePageProps {
  onNavigate: (section: NavSection) => void;
}

const WORKSPACES: Array<{
  id: NavSection;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'chat',
    title: 'AI Chat',
    description: 'Streaming conversations with file attachments, image analysis, and message editing.',
    icon: MessageSquare,
  },
  {
    id: 'research',
    title: 'Research',
    description: 'Break down complex questions with grounded web search and structured reports.',
    icon: Globe,
  },
  {
    id: 'documents',
    title: 'Documents',
    description: 'Draft, rewrite, summarize, and export structured reports cleanly.',
    icon: FileText,
  },
  {
    id: 'learning',
    title: 'Learning',
    description: 'Step-by-step explanations, worked examples, exercises, and answer review.',
    icon: BookOpen,
  },
  {
    id: 'images',
    title: 'Images',
    description: 'Provider-isolated image generation workflow and prompt crafting.',
    icon: ImageIcon,
  },
  {
    id: 'projects',
    title: 'Projects & GitHub',
    description: 'Create multi-language projects or connect GitHub repositories separately.',
    icon: FolderGit2,
  },
];

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();

  return (
    <div className="max-w-5xl mx-auto px-6 py-10 space-y-10">
      <section className="space-y-4">
        <p className="text-xs font-medium text-[var(--text-muted)]">
          Signed in as {user?.displayName} · {user?.authMode === 'google' ? 'Google Account' : 'Local Preview Session'}
        </p>
        <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight max-w-2xl">
          One unified workspace for everyday intelligence and serious software engineering.
        </h1>
        <p className="text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
          Start a conversation, research with real web sources, write structured documents, or enter
          Developer Studio for multi-language coding and local Android Termux execution.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-contrast)] text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <span>Start AI Chat</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="min-h-[44px] px-5 py-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <Code2 className="w-4 h-4" />
            <span>Enter Developer Studio</span>
          </button>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {WORKSPACES.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className="text-left p-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] transition-colors space-y-2.5 cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <Icon className="w-5 h-5 text-[var(--text-secondary)]" />
                <ArrowRight className="w-4 h-4 text-[var(--text-muted)]" />
              </div>
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {item.title}
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {item.description}
              </p>
            </button>
          );
        })}
      </section>
    </div>
  );
};
