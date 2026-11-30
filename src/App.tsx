import React, { useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { ExclusiveLogo } from './components/ExclusiveLogo';
import { GuestTransferModal } from './components/GuestTransferModal';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ChatProvider, useChat } from './contexts/ChatContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ChatPage } from './pages/ChatPage';
import { DeveloperStudioPage } from './pages/DeveloperStudioPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { HomePage } from './pages/HomePage';
import { ImagesPage } from './pages/ImagesPage';
import { LearningPage } from './pages/LearningPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ResearchPage } from './pages/ResearchPage';
import { SettingsPage } from './pages/SettingsPage';
import type { NavSection } from './types';

const AppContent: React.FC = () => {
  const {
    user,
    loading,
    authModalOpen,
    closeAuthModal,
  } = useAuth();
  const { selectConversation, refreshConversations } = useChat();
  const [section, setSection] = useState<NavSection>('chat');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen exclusive-ambient-bg flex flex-col items-center justify-center gap-4 px-4">
        <div className="p-6 rounded-3xl glass-floating flex flex-col items-center gap-3">
          <ExclusiveLogo showTagline />
          <div className="w-40 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full w-1/2 bg-gradient-to-r from-[#3478F6] to-[#55B7FF] animate-pulse rounded-full" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const handleGuestTransferImported = async (newConvId: string) => {
    await refreshConversations();
    selectConversation(newConvId);
    setSection('chat');
  };

  return (
    <>
      <Layout active={section} onNavigate={setSection}>
        {section === 'home' && <HomePage onNavigate={setSection} />}
        {section === 'chat' && <ChatPage />}
        {section === 'research' && <ResearchPage />}
        {section === 'documents' && <DocumentsPage />}
        {section === 'learning' && <LearningPage />}
        {section === 'images' && <ImagesPage />}
        {section === 'projects' && (
          <ProjectsPage
            onOpenProjectInStudio={(projectId) => {
              setSelectedProjectId(projectId);
              setSection('studio');
            }}
          />
        )}
        {section === 'studio' && <DeveloperStudioPage initialProjectId={selectedProjectId} />}
        {section === 'settings' && <SettingsPage />}
      </Layout>

      {authModalOpen && <AuthGate modal onClose={closeAuthModal} />}
      <GuestTransferModal onImported={(convId) => void handleGuestTransferImported(convId)} />
    </>
  );
};

export const App: React.FC = () => (
  <ThemeProvider>
    <AuthProvider>
      <ChatProvider>
        <AppContent />
      </ChatProvider>
    </AuthProvider>
  </ThemeProvider>
);

export default App;
