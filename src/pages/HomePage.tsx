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
    description: 'Conversations with multi-file uploads, photo & video analysis, and message editing.',
    icon: MessageSquare,
  },
  {
    id: 'research',
    title: 'Research',
    description: 'Break down complex topics into structured briefs with verified citations.',
    icon: Globe,
  },
  {
    id: 'documents',
    title: 'Documents',
    description: 'Draft, rewrite, summarize, and export polished Markdown or plain-text reports.',
    icon: FileText,
  },
  {
    id: 'learning',
    title: 'Learning',
    description: 'Step-by-step explanations, worked examples, practice exercises, and answer review.',
    icon: BookOpen,
  },
  {
    id: 'images',
    title: 'Images',
    description: 'Create visual assets from descriptive text prompts in a dedicated studio.',
    icon: ImageIcon,
  },
  {
    id: 'projects',
    title: 'Projects & GitHub',
    description: 'Organize multi-language software projects and connect GitHub repositories.',
    icon: FolderGit2,
  },
];

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { user, openAuthModal } = useAuth();

  const authLabel =
    user?.authMode === 'google'
      ? 'Google Account'
      : user?.authMode === 'apple'
      ? 'Apple Account'
      : user?.authMode === 'email'
      ? 'EXCLUSIVE Account'
      : 'Temporary Guest Session';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
      <section className="p-6 sm:p-8 rounded-3xl glass-floating space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium text-[var(--text-secondary)]">
            {user?.displayName || 'User'} &middot; {authLabel}
          </p>
          {user?.isGuest && (
            <button
              type="button"
              onClick={openAuthModal}
              className="text-xs font-medium text-[var(--accent-electric)] hover:underline cursor-pointer"
            >
              Sign in to save work
            </button>
          )}
        </div>

        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight max-w-2xl text-[var(--text-primary)]">
          Intelligence without limits, unified with serious software engineering.
        </h1>

        <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
          Move seamlessly between conversations, research reports, documents, interactive learning,
          and a full multi-language Developer Studio with local Android Termux execution.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl glass-btn-primary text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <span>Start AI Chat</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl glass-btn-secondary text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Code2 className="w-4 h-4 text-[var(--accent-electric)]" />
            <span>Open Developer Studio</span>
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
              className="text-left p-5 rounded-2xl glass-panel hover:border-[var(--glass-border-strong)] transition-all space-y-3 cursor-pointer group"
            >
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl glass-panel flex items-center justify-center">
                  <Icon className="w-4 h-4 text-[var(--accent-electric)]" />
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition-colors" />
              </div>
              <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                {item.title}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                {item.description}
              </p>
            </button>
          );
        })}
      </section>
    </div>
  );
};
