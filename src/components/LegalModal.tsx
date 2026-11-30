import React from 'react';
import { X } from 'lucide-react';

interface LegalModalProps {
  doc: 'terms' | 'privacy' | null;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ doc, onClose }) => {
  if (!doc) return null;

  const isTerms = doc === 'terms';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#040711]/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isTerms ? 'Terms of Service' : 'Privacy Policy'}
    >
      <div
        className="w-full max-w-lg rounded-2xl glass-floating p-6 space-y-4 max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--glass-border)] pb-3">
          <h2 className="font-display text-lg font-semibold">
            {isTerms ? 'EXCLUSIVE AI Terms of Service' : 'EXCLUSIVE AI Privacy Policy'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[36px] min-w-[36px] rounded-lg glass-btn-secondary flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isTerms ? (
          <div className="space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
            <p>
              Welcome to EXCLUSIVE AI. By creating an account or using the platform as a guest, you
              agree to use EXCLUSIVE AI responsibly and comply with applicable laws.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">1. Accounts & Security:</strong> You
              are responsible for safeguarding your login credentials and connected repository
              tokens. Do not share active sessions or bypass rate limits.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">2. Developer Studio & Local Execution:</strong>{' '}
              Commands run inside your local Android Termux bridge execute directly in your device
              workspace. Always review proposed file edits and commands before approving them.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">3. Content & Uploads:</strong> You
              retain ownership of documents, media, code, and prompts you submit to EXCLUSIVE AI.
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-xs text-[var(--text-secondary)] leading-relaxed">
            <p>
              EXCLUSIVE AI is engineered with clear privacy separation between Guest Mode and
              registered user accounts.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">1. Guest Mode Non-Persistence:</strong>{' '}
              Conversations created as a guest exist strictly in temporary client memory during your
              session. Guest chats and ephemeral uploads are never written to the persistent account
              database, and are cleared when you sign out or reset the chat.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">2. Registered Accounts:</strong> Saved
              conversations, project files, preferences, and attachments are strictly isolated per
              owner account and never exposed to other users.
            </p>
            <p>
              <strong className="text-[var(--text-primary)]">3. Account Linking:</strong> Federated
              sign-in identities are linked to existing accounts only when verified email claims
              match.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
