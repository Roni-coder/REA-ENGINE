export type RegularSymbolId =
  | 'SYM-R1'
  | 'SYM-R2'
  | 'SYM-R3'
  | 'SYM-R4'
  | 'SYM-R5'
  | 'SYM-R6'
  | 'SYM-R7'
  | 'SYM-R8';

export type SpecialSymbolId = 'SYM-WILD' | 'SYM-SCATTER';

export type SymbolId = SpecialSymbolId | RegularSymbolId;

export type VerificationStatus = 'VERIFIED' | 'OBSERVED' | 'UNKNOWN';

export type TileAnimationState =
  | 'idle'
  | 'spinning'
  | 'landing'
  | 'winning'
  | 'removing'
  | 'falling';

export interface SymbolMeta {
  id: SymbolId;
  name: string;
  tier: 'special' | 'high' | 'mid' | 'low';
  status: VerificationStatus;
  canBeGoldPlated: boolean;
  isPlaceholderGraphic: boolean;
}

export interface GridCell {
  id: string;
  symbolId: SymbolId;
  isGoldPlated: boolean;
  animationState: TileAnimationState;
}

export type GameMode = 'base' | 'free-spins';

export const REEL_COUNT = 5;
export const ROW_COUNT = 4;
export const GOLD_PLATED_REEL_INDICES = new Set([1, 2, 3]);
export const BASE_MULTIPLIERS = [1, 2, 3, 5] as const;
export const FREE_SPIN_MULTIPLIERS = [2, 4, 6, 10] as const;
