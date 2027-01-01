interface GameHeaderProps {
  demoCredits: number;
  lastWin: number;
  spinCount: number;
}

export function GameHeader({ demoCredits, lastWin, spinCount }: GameHeaderProps) {
  return (
    <header className="game-header">
      <div className="game-header__brand">
        <span className="game-header__tag">DEMO &middot; 1,024 WAYS</span>
        <h1 className="game-header__title">MAHJONG WAYS</h1>
      </div>
      <div className="game-header__stats" aria-label="Game information">
        <div className="stat-pill">
          <span className="stat-pill__label">Demo Credit</span>
          <span className="stat-pill__value">{demoCredits.toLocaleString('en-US')}</span>
        </div>
        <div className="stat-pill">
          <span className="stat-pill__label">Win</span>
          <span className="stat-pill__value stat-pill__value--gold">
            {lastWin.toLocaleString('en-US')}
          </span>
        </div>
        <div className="stat-pill stat-pill--compact">
          <span className="stat-pill__label">Spin</span>
          <span className="stat-pill__value">{spinCount}</span>
        </div>
      </div>
    </header>
  );
}
