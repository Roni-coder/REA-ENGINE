import { SYMBOL_BY_ID } from '../../data/symbols';
import type { GridCell, TileAnimationState } from '../../types/game';
import { SymbolGlyph } from './SymbolGlyph';
import './symbols.css';

interface MahjongTileProps {
  cell: GridCell;
  animationDelayMs?: number;
}

const ANIMATION_CLASS_MAP: Record<TileAnimationState, string> = {
  idle: '',
  spinning: 'anim-reel-spinning',
  landing: 'anim-symbol-landing',
  winning: 'anim-symbol-winning',
  removing: 'anim-symbol-removing',
  falling: 'anim-symbol-falling',
};

export function MahjongTile({ cell, animationDelayMs = 0 }: MahjongTileProps) {
  const meta = SYMBOL_BY_ID[cell.symbolId];
  const isWild = cell.symbolId === 'SYM-WILD';
  const isScatter = cell.symbolId === 'SYM-SCATTER';

  const classes = [
    'mahjong-tile',
    isWild ? 'mahjong-tile--wild' : '',
    isScatter ? 'mahjong-tile--scatter' : '',
    cell.isGoldPlated ? 'mahjong-tile--gold' : '',
    ANIMATION_CLASS_MAP[cell.animationState],
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={animationDelayMs > 0 ? { animationDelay: `${animationDelayMs}ms` } : undefined}
      title={`${meta.name}${cell.isGoldPlated ? ' (Gold-Plated)' : ''} [${meta.status}]`}
      aria-label={meta.name}
    >
      <div className="mahjong-tile__face">
        <SymbolGlyph symbolId={cell.symbolId} />
      </div>
      {cell.isGoldPlated ? <span className="mahjong-tile__glint" aria-hidden="true" /> : null}
    </div>
  );
}
