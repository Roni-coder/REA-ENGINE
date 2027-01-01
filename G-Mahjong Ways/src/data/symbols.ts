import {
  GOLD_PLATED_REEL_INDICES,
  REEL_COUNT,
  ROW_COUNT,
  type GridCell,
  type RegularSymbolId,
  type SymbolId,
  type SymbolMeta,
} from '../types/game';

export const SYMBOL_CATALOG: readonly SymbolMeta[] = [
  {
    id: 'SYM-WILD',
    name: 'Wild (Gold Ingot)',
    tier: 'special',
    status: 'VERIFIED',
    canBeGoldPlated: false,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-SCATTER',
    name: 'Scatter',
    tier: 'special',
    status: 'OBSERVED',
    canBeGoldPlated: false,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R1',
    name: 'Regular #1 (Green Symbol)',
    tier: 'high',
    status: 'OBSERVED',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R2',
    name: 'Regular #2',
    tier: 'high',
    status: 'UNKNOWN',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R3',
    name: 'Regular #3',
    tier: 'mid',
    status: 'UNKNOWN',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R4',
    name: 'Regular #4',
    tier: 'mid',
    status: 'UNKNOWN',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R5',
    name: 'Regular #5',
    tier: 'mid',
    status: 'UNKNOWN',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R6',
    name: 'Regular #6',
    tier: 'low',
    status: 'UNKNOWN',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R7',
    name: 'Regular #7',
    tier: 'low',
    status: 'UNKNOWN',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
  {
    id: 'SYM-R8',
    name: 'Regular #8',
    tier: 'low',
    status: 'OBSERVED',
    canBeGoldPlated: true,
    isPlaceholderGraphic: true,
  },
] as const;

export const SYMBOL_BY_ID: Record<SymbolId, SymbolMeta> = SYMBOL_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SymbolId, SymbolMeta>,
);

const REGULAR_SYMBOLS: readonly RegularSymbolId[] = [
  'SYM-R1',
  'SYM-R2',
  'SYM-R3',
  'SYM-R4',
  'SYM-R5',
  'SYM-R6',
  'SYM-R7',
  'SYM-R8',
];

const INITIAL_GRID_SYMBOLS: readonly (readonly SymbolId[])[] = [
  ['SYM-R1', 'SYM-R3', 'SYM-R5', 'SYM-R8'],
  ['SYM-R2', 'SYM-WILD', 'SYM-R1', 'SYM-R6'],
  ['SYM-R4', 'SYM-R1', 'SYM-SCATTER', 'SYM-R2'],
  ['SYM-R7', 'SYM-R4', 'SYM-R3', 'SYM-R5'],
  ['SYM-R8', 'SYM-R2', 'SYM-R6', 'SYM-R1'],
];

const INITIAL_GOLD_MASK: readonly (readonly boolean[])[] = [
  [false, false, false, false],
  [true, false, true, false],
  [false, true, false, false],
  [false, true, false, true],
  [false, false, false, false],
];

export function createInitialGrid(): GridCell[][] {
  return Array.from({ length: REEL_COUNT }, (_, reelIndex) =>
    Array.from({ length: ROW_COUNT }, (_, rowIndex) => ({
      id: `r${reelIndex}-c${rowIndex}-init`,
      symbolId: INITIAL_GRID_SYMBOLS[reelIndex][rowIndex],
      isGoldPlated:
        GOLD_PLATED_REEL_INDICES.has(reelIndex) && INITIAL_GOLD_MASK[reelIndex][rowIndex],
      animationState: 'idle',
    })),
  );
}

export function createDemoSpinGrid(seedOffset: number): GridCell[][] {
  return Array.from({ length: REEL_COUNT }, (_, reelIndex) =>
    Array.from({ length: ROW_COUNT }, (_, rowIndex) => {
      const roll = Math.random();
      let symbolId: SymbolId;

      if (roll < 0.06 && reelIndex >= 1 && reelIndex <= 3) {
        symbolId = 'SYM-WILD';
      } else if (roll < 0.1) {
        symbolId = 'SYM-SCATTER';
      } else {
        const index = Math.floor(Math.random() * REGULAR_SYMBOLS.length);
        symbolId = REGULAR_SYMBOLS[index];
      }

      const canGold =
        GOLD_PLATED_REEL_INDICES.has(reelIndex) &&
        SYMBOL_BY_ID[symbolId].canBeGoldPlated;

      return {
        id: `r${reelIndex}-c${rowIndex}-${seedOffset}`,
        symbolId,
        isGoldPlated: canGold && Math.random() < 0.28,
        animationState: 'landing',
      };
    }),
  );
}
