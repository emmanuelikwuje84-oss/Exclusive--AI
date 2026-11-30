import React from 'react';

interface ExclusiveLogoProps {
  compact?: boolean;
  showTagline?: boolean;
}

export const ExclusiveLogo: React.FC<ExclusiveLogoProps> = ({
  compact = false,
  showTagline = false,
}) => {
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <div className="w-8 h-8 rounded-xl glass-panel flex items-center justify-center relative overflow-hidden shrink-0">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <defs>
            <linearGradient id="exclusiveBrandGrad" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#55B7FF" />
              <stop offset="52%" stopColor="#3478F6" />
              <stop offset="100%" stopColor="#8968FF" />
            </linearGradient>
          </defs>
          <path
            d="M12 2.5L20.5 7.4V16.6L12 21.5L3.5 16.6V7.4L12 2.5Z"
            stroke="url(#exclusiveBrandGrad)"
            strokeWidth="1.75"
          />
          <path
            d="M8 9.2H16M8 12H14M8 14.8H16"
            stroke="#F5F7FF"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="font-display text-sm font-bold tracking-wide text-[var(--text-primary)] whitespace-nowrap">
            EXCLUSIVE AI
          </div>
          {showTagline && (
            <div className="text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
              Intelligence without limits.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
