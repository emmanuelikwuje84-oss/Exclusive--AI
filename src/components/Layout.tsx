import React, { useState } from 'react';
import {
  BookOpen,
  Code2,
  FileText,
  FolderGit2,
  Globe,
  Home,
  Image as ImageIcon,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useChat } from '../contexts/ChatContext';
import type { NavSection } from '../types';
import { ExclusiveLogo } from './ExclusiveLogo';

interface LayoutProps {
  active: NavSection;
  onNavigate: (section: NavSection) => void;
  children: React.ReactNode;
}

const WORKSPACE_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'projects', label: 'Projects', icon: FolderGit2 },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'learning', label: 'Learning', icon: BookOpen },
  { id: 'images', label: 'Images', icon: ImageIcon },
  { id: 'studio', label: 'Developer Studio', icon: Code2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_TABS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'documents', label: 'Docs', icon: FileText },
  { id: 'studio', label: 'Studio', icon: Code2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Layout: React.FC<LayoutProps> = ({ active, onNavigate, children }) => {
  const { user, logout, openAuthModal, guestMessages, clearGuestConversation } = useAuth();
  const {
    conversations,
    activeConversationId,
    searchQuery,
    setSearchQuery,
    selectConversation,
    startNewChat,
    deleteConversation,
  } = useChat();

  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleSelectSection = (sec: NavSection) => {
    onNavigate(sec);
    setDrawerOpen(false);
  };

  const handleNewChat = () => {
    startNewChat();
    onNavigate('chat');
    setDrawerOpen(false);
  };

  const handleOpenConversation = (id: string) => {
    selectConversation(id);
    onNavigate('chat');
    setDrawerOpen(false);
  };

  const renderSidebarInner = (isCollapsed: boolean) => (
    <div className="h-full flex flex-col">
      {/* Brand + Collapse Toggle */}
      <div className="h-14 px-3 border-b border-[var(--glass-border)] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => handleSelectSection('home')}
          className="cursor-pointer min-w-0"
          aria-label="EXCLUSIVE AI Home"
        >
          <ExclusiveLogo compact={isCollapsed} />
        </button>
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden md:flex w-8 h-8 rounded-xl items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
        >
          {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation"
          className="md:hidden w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary New Chat + Search */}
      <div className="p-3 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={handleNewChat}
          title="New Chat"
          className={`w-full min-h-[40px] rounded-xl glass-btn-primary text-xs font-semibold flex items-center ${
            isCollapsed ? 'justify-center px-0' : 'justify-center gap-2 px-3'
          } cursor-pointer`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!isCollapsed && <span>New Chat</span>}
        </button>

        {!isCollapsed && !user?.isGuest && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search conversations"
              className="w-full min-h-[36px] pl-8 pr-3 rounded-xl glass-input text-xs"
            />
          </div>
        )}
      </div>

      {/* Scrollable Middle: Workspaces & Recent Conversations */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-4">
        <nav aria-label="Workspace navigation" className="space-y-0.5">
          {!isCollapsed && (
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Workspaces
            </div>
          )}
          {WORKSPACE_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => handleSelectSection(item.id)}
                className={`w-full min-h-[38px] px-2.5 rounded-xl text-xs font-medium flex items-center ${
                  isCollapsed ? 'justify-center' : 'gap-2.5'
                } transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[rgba(52,120,246,0.20)] border border-[var(--glass-border-strong)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {!isCollapsed && (
          <div className="space-y-1.5 pt-2 border-t border-[var(--glass-border)]">
            <div className="px-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {user?.isGuest ? 'Guest Session' : 'Recent Conversations'}
              </span>
            </div>

            {user?.isGuest ? (
              <div className="p-3 rounded-2xl glass-panel space-y-2.5">
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  Temporary chat mode is active. Guest messages stay only in this session and are
                  never saved to a database.
                </p>
                {guestMessages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearGuestConversation();
                      onNavigate('chat');
                    }}
                    className="w-full min-h-[34px] px-2.5 rounded-xl glass-btn-secondary text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Temporary Chat</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="w-full min-h-[36px] px-2.5 rounded-xl glass-btn-primary text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Sign In to Save History</span>
                </button>
              </div>
            ) : conversations.length === 0 ? (
              <div className="px-2 py-2 text-xs text-[var(--text-muted)]">
                No conversations yet.
              </div>
            ) : (
              <div className="space-y-0.5">
                {conversations.slice(0, 20).map((conv) => (
                  <div
                    key={conv.id}
                    className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs ${
                      active === 'chat' && activeConversationId === conv.id
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium border border-[var(--glass-border)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] border border-transparent'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenConversation(conv.id)}
                      className="flex-1 text-left truncate cursor-pointer py-0.5"
                    >
                      {conv.title}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${conv.title}`}
                      onClick={() => void deleteConversation(conv.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-[var(--text-muted)] hover:text-red-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Account Footer */}
      <div className="p-3 border-t border-[var(--glass-border)] shrink-0">
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={user?.isGuest ? openAuthModal : () => handleSelectSection('settings')}
              title={user?.displayName || 'Account'}
              className="w-9 h-9 rounded-xl glass-panel flex items-center justify-center text-xs font-semibold text-[var(--accent-electric)] cursor-pointer"
            >
              {(user?.displayName || 'E').slice(0, 1).toUpperCase()}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-9 h-9 rounded-xl glass-btn-secondary flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => (user?.isGuest ? openAuthModal() : handleSelectSection('settings'))}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
            >
              <div className="w-8 h-8 rounded-xl glass-panel flex items-center justify-center text-xs font-bold text-[var(--accent-electric)] shrink-0">
                {(user?.displayName || 'E').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate group-hover:text-[var(--accent-electric)] transition-colors">
                  {user?.displayName || 'User'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  {user?.isGuest ? 'Guest · Sign In' : user?.email}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              title={user?.isGuest ? 'Exit Guest Session' : 'Sign Out'}
              aria-label={user?.isGuest ? 'Exit Guest Session' : 'Sign Out'}
              className="w-8 h-8 rounded-xl glass-btn-secondary flex items-center justify-center text-[var(--text-secondary)] hover:text-red-400 cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen flex exclusive-ambient-bg text-[var(--text-primary)] overflow-hidden">
      {/* Desktop / Tablet Collapsible Glass Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 glass-sidebar transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-68'
        }`}
      >
        {renderSidebarInner(collapsed)}
      </aside>

      {/* Mobile Slide-Over Glass Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm md:hidden flex"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="w-72 max-w-[85vw] h-full glass-sidebar flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarInner(false)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Compact Mobile Top Header */}
        <header className="h-12 px-3 border-b border-[var(--glass-border)] glass-floating flex md:hidden items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="w-9 h-9 rounded-xl glass-btn-secondary flex items-center justify-center cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <span className="font-display text-sm font-bold tracking-wide text-[var(--text-primary)]">
            EXCLUSIVE AI
          </span>
          <button
            type="button"
            onClick={handleNewChat}
            aria-label="New Chat"
            className="w-9 h-9 rounded-xl glass-btn-secondary flex items-center justify-center cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto min-h-0">{children}</main>

        {/* Compact Mobile Bottom Thumb Bar (<= 15% viewport height) */}
        <nav
          aria-label="Quick navigation"
          className="md:hidden h-14 px-2 border-t border-[var(--glass-border)] glass-floating grid grid-cols-5 items-center shrink-0"
        >
          {MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                className={`h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                  isActive ? 'text-[var(--accent-electric)]' : 'text-[var(--text-muted)]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
