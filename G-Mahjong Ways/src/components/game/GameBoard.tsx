import type { GridCell } from '../../types/game';
import { MahjongTile } from '../symbols/MahjongTile';

interface GameBoardProps {
  grid: GridCell[][];
  isSpinning: boolean;
  turbo: boolean;
}

export function GameBoard({ grid, isSpinning, turbo }: GameBoardProps) {
  return (
    <section className="reel-frame" aria-label="Mahjong Ways 5 by 4 reel grid">
      <span className="reel-frame__corner reel-frame__corner--tl" aria-hidden="true" />
      <span className="reel-frame__corner reel-frame__corner--tr" aria-hidden="true" />
      <span className="reel-frame__corner reel-frame__corner--bl" aria-hidden="true" />
      <span className="reel-frame__corner reel-frame__corner--br" aria-hidden="true" />

      <div className="reel-grid">
        {grid.map((reel, reelIndex) => (
          <div
            key={`reel-${reelIndex}`}
            className={[
              'reel-column',
              reelIndex >= 1 && reelIndex <= 3 ? 'reel-column--gold-zone' : '',
              isSpinning ? 'anim-reel-spinning' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={
              isSpinning
                ? { animationDelay: `${reelIndex * (turbo ? 20 : 45)}ms` }
                : undefined
            }
          >
            {reel.map((cell, rowIndex) => (
              <MahjongTile
                key={cell.id}
                cell={cell}
                animationDelayMs={
                  cell.animationState === 'landing'
                    ? reelIndex * (turbo ? 25 : 55) + rowIndex * 18
                    : 0
                }
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
