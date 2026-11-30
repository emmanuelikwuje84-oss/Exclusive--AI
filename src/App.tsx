import React, { useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './contexts/AuthContext';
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
  const { user, loading } = useAuth();
  const [section, setSection] = useState<NavSection>('home');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-secondary)] flex items-center justify-center text-sm">
        Loading EXCLUSIVE AI...
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  return (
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
  );
};

export const App: React.FC = () => (
  <ThemeProvider>
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  </ThemeProvider>
);

export default App;
