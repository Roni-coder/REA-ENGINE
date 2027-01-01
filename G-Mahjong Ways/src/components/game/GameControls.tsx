interface GameControlsProps {
  isSpinning: boolean;
  turbo: boolean;
  autoplay: boolean;
  soundEnabled: boolean;
  settingsOpen: boolean;
  onSpin: () => void;
  onToggleTurbo: () => void;
  onToggleAutoplay: () => void;
  onToggleSound: () => void;
  onToggleSettings: () => void;
}

export function GameControls({
  isSpinning,
  turbo,
  autoplay,
  soundEnabled,
  settingsOpen,
  onSpin,
  onToggleTurbo,
  onToggleAutoplay,
  onToggleSound,
  onToggleSettings,
}: GameControlsProps) {
  return (
    <footer className="controls-bar" aria-label="Game controls">
      <button
        type="button"
        className={['ctrl-btn', turbo ? 'ctrl-btn--active' : ''].filter(Boolean).join(' ')}
        onClick={onToggleTurbo}
        aria-pressed={turbo}
        title="Toggle Turbo Spin"
      >
        <svg viewBox="0 0 24 24" className="ctrl-btn__icon" aria-hidden="true">
          <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" fill="currentColor" />
        </svg>
        <span className="ctrl-btn__label">Turbo</span>
      </button>

      <button
        type="button"
        className={['ctrl-btn', autoplay ? 'ctrl-btn--active' : ''].filter(Boolean).join(' ')}
        onClick={onToggleAutoplay}
        aria-pressed={autoplay}
        title="Toggle Autoplay Demo"
      >
        <svg viewBox="0 0 24 24" className="ctrl-btn__icon" aria-hidden="true">
          <path
            d="M17 2l4 4-4 4M3 11V9a4 4 0 014-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 01-4 4H3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="ctrl-btn__label">Auto</span>
      </button>

      <button
        type="button"
        className={['spin-btn', isSpinning ? 'spin-btn--spinning' : ''].filter(Boolean).join(' ')}
        onClick={onSpin}
        disabled={isSpinning}
        aria-label="Spin reels (local demo)"
      >
        <span className="spin-btn__ring">
          <svg viewBox="0 0 24 24" className="spin-btn__icon" aria-hidden="true">
            <path
              d="M21 12a9 9 0 11-2.64-6.36M21 4v5h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      <button
        type="button"
        className={['ctrl-btn', soundEnabled ? 'ctrl-btn--active' : ''].filter(Boolean).join(' ')}
        onClick={onToggleSound}
        aria-pressed={soundEnabled}
        title="Toggle Sound"
      >
        <svg viewBox="0 0 24 24" className="ctrl-btn__icon" aria-hidden="true">
          <path
            d="M11 5L6 9H2v6h4l5 4V5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {soundEnabled ? (
            <path
              d="M15.54 8.46a5 5 0 010 7.07M19.07 4.93a10 10 0 010 14.14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M22 9l-6 6M16 9l6 6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          )}
        </svg>
        <span className="ctrl-btn__label">{soundEnabled ? 'On' : 'Mute'}</span>
      </button>

      <button
        type="button"
        className={['ctrl-btn', settingsOpen ? 'ctrl-btn--active' : ''].filter(Boolean).join(' ')}
        onClick={onToggleSettings}
        aria-expanded={settingsOpen}
        title="Game Settings"
      >
        <svg viewBox="0 0 24 24" className="ctrl-btn__icon" aria-hidden="true">
          <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
          <path
            d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
        </svg>
        <span className="ctrl-btn__label">Set</span>
      </button>
    </footer>
  );
}
