import { useCallback, useEffect, useRef, useState } from 'react';
import { GameBoard } from './components/game/GameBoard';
import { GameControls } from './components/game/GameControls';
import { GameHeader } from './components/game/GameHeader';
import { MultiplierBar } from './components/game/MultiplierBar';
import './components/game/game.css';
import { createDemoSpinGrid, createInitialGrid } from './data/symbols';
import type { GameMode, GridCell } from './types/game';

function App() {
  const [grid, setGrid] = useState<GridCell[][]>(() => createInitialGrid());
  const [isSpinning, setIsSpinning] = useState(false);
  const [turbo, setTurbo] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mode, setMode] = useState<GameMode>('base');
  const [multiplierIndex, setMultiplierIndex] = useState(0);
  const [spinCount, setSpinCount] = useState(0);
  const [demoCredits] = useState(10000);
  const [lastWin] = useState(0);

  const spinCounterRef = useRef(0);
  const timeoutRef = useRef<number | null>(null);

  const clearPendingSpin = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }, []);

  const triggerDemoSpin = useCallback(() => {
    if (isSpinning) {
      return;
    }

    setIsSpinning(true);
    setMultiplierIndex(0);

    const spinDurationMs = turbo ? 320 : 720;
    clearPendingSpin();

    timeoutRef.current = window.setTimeout(() => {
      spinCounterRef.current += 1;
      setGrid(createDemoSpinGrid(spinCounterRef.current));
      setSpinCount((count) => count + 1);
      setIsSpinning(false);
      timeoutRef.current = null;
    }, spinDurationMs);
  }, [clearPendingSpin, isSpinning, turbo]);

  useEffect(() => {
    if (!autoplay || isSpinning) {
      return;
    }

    const delayMs = turbo ? 450 : 950;
    const autoTimer = window.setTimeout(() => {
      triggerDemoSpin();
    }, delayMs);

    return () => {
      window.clearTimeout(autoTimer);
    };
  }, [autoplay, isSpinning, turbo, triggerDemoSpin]);

  useEffect(() => {
    return () => {
      clearPendingSpin();
    };
  }, [clearPendingSpin]);

  return (
    <div className="game-shell">
      <main className="game-stage">
        <GameHeader demoCredits={demoCredits} lastWin={lastWin} spinCount={spinCount} />
        <MultiplierBar mode={mode} activeIndex={multiplierIndex} />
        <GameBoard grid={grid} isSpinning={isSpinning} turbo={turbo} />
        <GameControls
          isSpinning={isSpinning}
          turbo={turbo}
          autoplay={autoplay}
          soundEnabled={soundEnabled}
          settingsOpen={settingsOpen}
          onSpin={triggerDemoSpin}
          onToggleTurbo={() => setTurbo((prev) => !prev)}
          onToggleAutoplay={() => setAutoplay((prev) => !prev)}
          onToggleSound={() => setSoundEnabled((prev) => !prev)}
          onToggleSettings={() => setSettingsOpen((prev) => !prev)}
        />
        {settingsOpen ? (
          <section className="settings-drawer" aria-label="Game settings">
            <div className="settings-drawer__row">
              <span>Preview Multiplier Mode</span>
              <button
                type="button"
                className="mode-btn"
                onClick={() =>
                  setMode((prev) => (prev === 'base' ? 'free-spins' : 'base'))
                }
              >
                {mode === 'base' ? 'Base (x1–x5)' : 'Free Spins (x2–x10)'}
              </button>
            </div>
            <div className="settings-drawer__row">
              <span>Sound</span>
              <span>{soundEnabled ? 'Enabled (audio placeholder)' : 'Muted'}</span>
            </div>
            <p className="settings-drawer__note">
              Simulasi visual lokal tanpa taruhan uang sungguhan. Simbol menggunakan ilustrasi SVG
              original berbasis dokumentasi publik.
            </p>
          </section>
        ) : null}
      </main>
    </div>
  );
}

export default App;
