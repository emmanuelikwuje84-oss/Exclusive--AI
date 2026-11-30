import React, { useState } from 'react';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface GuestTransferModalProps {
  onImported: (conversationId: string) => void;
}

export const GuestTransferModal: React.FC<GuestTransferModalProps> = ({ onImported }) => {
  const { pendingGuestTransfer, confirmGuestTransfer } = useAuth();
  const [transferChecked, setTransferChecked] = useState(false); // Explicitly OFF by default
  const [saving, setSaving] = useState(false);

  if (!pendingGuestTransfer || pendingGuestTransfer.length === 0) return null;

  const handleConfirm = async () => {
    setSaving(true);
    try {
      const convId = await confirmGuestTransfer(transferChecked);
      setTransferChecked(false);
      if (convId) onImported(convId);
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = async () => {
    setSaving(true);
    try {
      await confirmGuestTransfer(false);
      setTransferChecked(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#040711]/75 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Temporary conversation transfer option"
    >
      <div className="w-full max-w-md rounded-2xl glass-floating p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl glass-panel flex items-center justify-center shrink-0 text-[#55B7FF]">
            <ArrowRightLeft className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold">
              Keep your temporary conversation?
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              You had an active guest conversation ({pendingGuestTransfer.length} messages). By
              default, guest conversations are discarded when your account session begins.
            </p>
          </div>
        </div>

        <label className="flex items-start gap-3 p-3.5 rounded-xl glass-panel cursor-pointer">
          <input
            type="checkbox"
            checked={transferChecked}
            onChange={(e) => setTransferChecked(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#3478F6] cursor-pointer"
          />
          <span className="text-xs text-[var(--text-primary)] leading-relaxed">
            Explicitly save my temporary guest conversation into my EXCLUSIVE AI account history
          </span>
        </label>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleDiscard()}
            className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-secondary text-xs font-medium cursor-pointer"
          >
            Discard Guest Chat
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleConfirm()}
            className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-primary text-xs font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{transferChecked ? 'Save & Continue' : 'Continue Fresh'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
