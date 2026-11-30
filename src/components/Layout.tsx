import React from 'react';
import {
  BookOpen,
  Code2,
  FileText,
  FolderGit2,
  Globe,
  Home,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import type { NavSection } from '../types';

interface LayoutProps {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'general' | 'developer' | 'system';
}> = [
  { id: 'home', label: 'Home', icon: Home, group: 'general' },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare, group: 'general' },
  { id: 'research', label: 'Research', icon: Globe, group: 'general' },
  { id: 'documents', label: 'Documents', icon: FileText, group: 'general' },
  { id: 'learning', label: 'Learning', icon: BookOpen, group: 'general' },
  { id: 'images', label: 'Images', icon: ImageIcon, group: 'general' },
  { id: 'projects', label: 'Projects', icon: FolderGit2, group: 'developer' },
  { id: 'studio', label: 'Developer Studio', icon: Code2, group: 'developer' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'system' },
];

export const Layout: React.FC<LayoutProps> = ({ active, onNavigate, children }) => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isStudio = active === 'studio';
  const currentLabel = NAV_ITEMS.find((i) => i.id === active)?.label || 'Home';

  return (
    <div className="h-screen w-full flex flex-col md:flex-row bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {/* Desktop & Tablet Sidebar */}
      <aside className="hidden md:flex md:flex-col w-60 shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="h-14 px-5 flex items-center border-b border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-display text-base font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            EXCLUSIVE AI
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Main navigation">
          <div className="space-y-1">
            {NAV_ITEMS.filter((i) => i.group === 'general').map((item) => {
              const Icon = item.icon;
              const isActive = active === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-1">
            <div className="px-3 pb-1 text-xs font-medium text-[var(--text-muted)]">
              Engineering
            </div>
            {NAV_ITEMS.filter((i) => i.group === 'developer').map((item) => {
              const Icon = item.icon;
              const isActive = active === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-1">
            {NAV_ITEMS.filter((i) => i.group === 'system').map((item) => {
              const Icon = item.icon;
              const isActive = active === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {user && (
          <div className="p-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                {user.displayName}
              </div>
              <div className="text-xs text-[var(--text-muted)] truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              title="Sign out"
              aria-label="Sign out"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar: 3 clean zones */}
        <header className="h-14 px-4 md:px-6 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="md:hidden font-display text-sm font-bold text-[var(--text-primary)] whitespace-nowrap shrink-0">
              EXCLUSIVE
            </span>
            <span className="text-sm font-medium text-[var(--text-secondary)] truncate">
              {currentLabel}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light or dark theme"
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {!isStudio && (
              <button
                type="button"
                onClick={() => onNavigate('studio')}
                className="min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium bg-[var(--accent-primary)] text-[var(--accent-contrast)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Developer Studio
              </button>
            )}
          </div>
        </header>

        <main className={`flex-1 min-h-0 ${isStudio ? 'overflow-hidden' : 'overflow-y-auto'} pb-16 md:pb-0`}>
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[var(--bg-surface)] border-t border-[var(--border-hairline)] grid grid-cols-5 items-center"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'research', label: 'Research', icon: Globe },
            { id: 'studio', label: 'Studio', icon: Code2 },
            { id: 'settings', label: 'Settings', icon: Settings },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                isActive ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
