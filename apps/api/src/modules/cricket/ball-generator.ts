import type { EngineBallInput } from './engine.js';
import type { WicketType } from '@krikbuzz/shared';

interface WeightedOutcome {
  weight: number;
  build: () => EngineBallInput;
}

const WICKET_TYPES: Array<{ type: WicketType; weight: number }> = [
  { type: 'CAUGHT', weight: 52 },
  { type: 'BOWLED', weight: 20 },
  { type: 'LBW', weight: 14 },
  { type: 'RUN_OUT', weight: 7 },
  { type: 'STUMPED', weight: 5 },
  { type: 'HIT_WICKET', weight: 2 },
];

function pickWeighted<T extends { weight: number }>(items: T[], rng: () => number): T {
  const total = items.reduce((sum, i) => sum + i.weight, 0);
  let r = rng() * total;
  for (const item of items) {
    r -= item.weight;
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

function pickWicketType(freeHit: boolean, rng: () => number): WicketType {
  if (freeHit) return 'RUN_OUT';
  return pickWeighted(WICKET_TYPES, rng).type;
}

/**
 * Generates realistic T20 delivery outcomes adapted by match phase
 * (powerplay, middle overs, death overs) and chase urgency.
 *
 * Phase thresholds (as fraction of `oversLimit`):
 * - Powerplay (`< 0.30`): higher boundary frequency with fielding restrictions.
 * - Middle overs (`0.30–0.75`): balanced rotation (singles/dots) and fewer risks.
 * - Death overs (`>= 0.75`): elevated boundaries, sixes, and wicket probability.
 * - Chase pressure (`requiredRunRate > 10.5`): boosts four/six weights to reflect attacking intent.
 */
export function generateSimulatedDelivery(context: {
  overNumber: number;
  oversLimit: number;
  wickets: number;
  freeHit: boolean;
  requiredRunRate: number | null;
  rng?: () => number;
}): EngineBallInput {
  const rng = context.rng ?? Math.random;
  const progress = context.overNumber / Math.max(1, context.oversLimit);
  const isPowerplay = progress < 0.3;
  const isDeath = progress >= 0.75;
  const pressure = context.requiredRunRate !== null && context.requiredRunRate > 10.5;

  const dotW = isDeath ? 20 : isPowerplay ? 30 : 28;
  const oneW = isDeath ? 26 : 36;
  const twoW = isDeath ? 12 : 9;
  const threeW = 1.5;
  const fourW = isPowerplay || isDeath || pressure ? 15 : 10;
  const sixW = isDeath || pressure ? 11 : isPowerplay ? 6 : 5;
  const wicketW = context.wickets >= 8 ? 3.5 : isDeath ? 6.5 : 4.2;
  const wideW = 3.2;
  const noBallW = 1.0;
  const byeW = 1.1;

  const outcomes: WeightedOutcome[] = [
    { weight: dotW, build: () => ({ runsOffBat: 0, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null }) },
    { weight: oneW, build: () => ({ runsOffBat: 1, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null }) },
    { weight: twoW, build: () => ({ runsOffBat: 2, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null }) },
    { weight: threeW, build: () => ({ runsOffBat: 3, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null }) },
    { weight: fourW, build: () => ({ runsOffBat: 4, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null }) },
    { weight: sixW, build: () => ({ runsOffBat: 6, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null }) },
    {
      weight: wicketW,
      build: () => {
        const wType = pickWicketType(context.freeHit, rng);
        return {
          runsOffBat: 0,
          extraType: 'NONE',
          extraRuns: 0,
          isWicket: true,
          wicketType: wType,
          dismissedRole: wType === 'RUN_OUT' && rng() < 0.4 ? 'NON_STRIKER' : 'STRIKER',
        };
      },
    },
    {
      weight: wideW,
      build: () => ({
        runsOffBat: 0,
        extraType: 'WIDE',
        extraRuns: rng() < 0.1 ? 2 : 1,
        isWicket: false,
        wicketType: null,
      }),
    },
    {
      weight: noBallW,
      build: () => ({
        runsOffBat: rng() < 0.35 ? 4 : rng() < 0.5 ? 1 : 0,
        extraType: 'NO_BALL',
        extraRuns: 1,
        isWicket: false,
        wicketType: null,
      }),
    },
    {
      weight: byeW,
      build: () => ({
        runsOffBat: 0,
        extraType: rng() < 0.55 ? 'LEG_BYE' : 'BYE',
        extraRuns: rng() < 0.2 ? 4 : 1,
        isWicket: false,
        wicketType: null,
      }),
    },
  ];

  return pickWeighted(outcomes, rng).build();
}

