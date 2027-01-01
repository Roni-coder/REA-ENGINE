import {
  BASE_MULTIPLIERS,
  FREE_SPIN_MULTIPLIERS,
  type GameMode,
} from '../../types/game';

interface MultiplierBarProps {
  mode: GameMode;
  activeIndex: number;
}

export function MultiplierBar({ mode, activeIndex }: MultiplierBarProps) {
  const values = mode === 'free-spins' ? FREE_SPIN_MULTIPLIERS : BASE_MULTIPLIERS;

  return (
    <div className="multiplier-bar" role="status" aria-label="Multiplier progression">
      <span className="multiplier-bar__label">
        {mode === 'free-spins' ? 'FREE SPINS' : 'MULTIPLIER'}
      </span>
      <div className="multiplier-bar__steps">
        {values.map((value, index) => {
          const isActive = index === activeIndex;
          return (
            <span
              key={value}
              className={[
                'multiplier-step',
                isActive ? 'multiplier-step--active anim-multiplier-active' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              x{value}
            </span>
          );
        })}
      </div>
    </div>
  );
}
