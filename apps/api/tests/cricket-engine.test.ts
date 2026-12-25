import { describe, expect, it } from 'vitest';
import { formatOvers, calcEconomy, calcRunRate, calcStrikeRate } from '@krikbuzz/shared';
import {
  applyDelivery,
  buildBallBadge,
  computeRequiredRunRate,
  reduceInningsStats,
  type EnginePlayer,
  type PersistedBallLike,
} from '../src/modules/cricket/engine.js';
import { generateSimulatedDelivery } from '../src/modules/cricket/ball-generator.js';

const battingRoster: EnginePlayer[] = Array.from({ length: 11 }, (_, i) => ({
  id: `bat-${i + 1}`,
  fullName: `Batter ${i + 1}`,
  shortName: `B${i + 1}`,
  role: i < 5 ? 'BAT' : i < 7 ? 'ALL' : 'BOWL',
  battingOrder: i + 1,
}));

const bowlingRoster: EnginePlayer[] = Array.from({ length: 11 }, (_, i) => ({
  id: `bowl-${i + 1}`,
  fullName: `Bowler ${i + 1}`,
  shortName: `BW${i + 1}`,
  role: i >= 6 ? 'BOWL' : i >= 4 ? 'ALL' : 'BAT',
  battingOrder: i + 1,
}));

function baseInnings() {
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extrasTotal: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
    target: null as number | null,
    strikerId: 'bat-1',
    nonStrikerId: 'bat-2',
    currentBowlerId: 'bowl-7',
    freeHit: false,
    partnershipRuns: 0,
    partnershipBalls: 0,
  };
}

describe('Cricket formatting & rate helpers', () => {
  it('formats overs in cricket notation', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(94)).toBe('15.4');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('calculates CRR, SR, and Economy safely on zero denominator', () => {
    expect(calcRunRate(0, 0)).toBe(0);
    expect(calcRunRate(186, 120)).toBe(9.3);
    expect(calcStrikeRate(85, 52)).toBe(163.46);
    expect(calcEconomy(32, 24)).toBe(8);
    expect(calcEconomy(10, 0)).toBe(0);
  });
});

describe('applyDelivery — core cricket laws', () => {
  it('rotates strike on odd runs and swaps back at end of over', () => {
    const res1 = applyDelivery({
      currentInnings: baseInnings(),
      battingRoster,
      bowlingRoster,
      dismissedIds: new Set(),
      bowlerLegalBalls: new Map(),
      deliveriesInCurrentOver: 0,
      oversLimit: 20,
      input: { runsOffBat: 1, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null },
    });

    expect(res1.runs).toBe(1);
    expect(res1.legalBalls).toBe(1);
    expect(res1.strikerId).toBe('bat-2');
    expect(res1.nonStrikerId).toBe('bat-1');
    expect(res1.overCompleted).toBe(false);

    // 6th legal ball with 1 run swaps twice (once for odd, once for end-of-over)
    const endOver = applyDelivery({
      currentInnings: { ...baseInnings(), legalBalls: 5, strikerId: 'bat-1', nonStrikerId: 'bat-2' },
      battingRoster,
      bowlingRoster,
      dismissedIds: new Set(),
      bowlerLegalBalls: new Map([['bowl-7', 5]]),
      deliveriesInCurrentOver: 5,
      oversLimit: 20,
      input: { runsOffBat: 1, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null },
    });

    expect(endOver.overCompleted).toBe(true);
    expect(endOver.completedOverNumber).toBe(0);
    expect(endOver.strikerId).toBe('bat-1'); // swapped twice
    expect(endOver.currentBowlerId).not.toBe('bowl-7');
  });

  it('handles WIDE and NO_BALL without consuming a legal ball and triggers free hit', () => {
    const wide = applyDelivery({
      currentInnings: baseInnings(),
      battingRoster,
      bowlingRoster,
      dismissedIds: new Set(),
      bowlerLegalBalls: new Map(),
      deliveriesInCurrentOver: 0,
      oversLimit: 20,
      input: { runsOffBat: 0, extraType: 'WIDE', extraRuns: 1, isWicket: false, wicketType: null },
    });
    expect(wide.runs).toBe(1);
    expect(wide.wides).toBe(1);
    expect(wide.legalBalls).toBe(0);
    expect(wide.nextDelivery.isLegal).toBe(false);

    const nb = applyDelivery({
      currentInnings: baseInnings(),
      battingRoster,
      bowlingRoster,
      dismissedIds: new Set(),
      bowlerLegalBalls: new Map(),
      deliveriesInCurrentOver: 1,
      oversLimit: 20,
      input: { runsOffBat: 4, extraType: 'NO_BALL', extraRuns: 1, isWicket: false, wicketType: null },
    });
    expect(nb.runs).toBe(5);
    expect(nb.noBalls).toBe(1);
    expect(nb.freeHit).toBe(true);
    expect(nb.legalBalls).toBe(0);
    expect(nb.nextDelivery.isFour).toBe(true);

    // Bowled on a free hit is NOT out
    const freeHitSave = applyDelivery({
      currentInnings: { ...baseInnings(), freeHit: true },
      battingRoster,
      bowlingRoster,
      dismissedIds: new Set(),
      bowlerLegalBalls: new Map(),
      deliveriesInCurrentOver: 2,
      oversLimit: 20,
      input: { runsOffBat: 0, extraType: 'NONE', extraRuns: 0, isWicket: true, wicketType: 'BOWLED' },
    });
    expect(freeHitSave.wickets).toBe(0);
    expect(freeHitSave.freeHit).toBe(false);

    // Run out on a free hit IS out
    const freeHitRunOut = applyDelivery({
      currentInnings: { ...baseInnings(), freeHit: true },
      battingRoster,
      bowlingRoster,
      dismissedIds: new Set(),
      bowlerLegalBalls: new Map(),
      deliveriesInCurrentOver: 2,
      oversLimit: 20,
      input: { runsOffBat: 0, extraType: 'NONE', extraRuns: 0, isWicket: true, wicketType: 'RUN_OUT' },
    });
    expect(freeHitRunOut.wickets).toBe(1);
    expect(freeHitRunOut.strikerId).toBe('bat-3');
  });

  it('completes chase immediately when target is reached', () => {
    const chase = applyDelivery({
      currentInnings: { ...baseInnings(), runs: 148, target: 150, legalBalls: 110, wickets: 3 },
      battingRoster,
      bowlingRoster,
      dismissedIds: new Set(['bat-1', 'bat-2', 'bat-3']),
      bowlerLegalBalls: new Map(),
      deliveriesInCurrentOver: 2,
      oversLimit: 20,
      input: { runsOffBat: 4, extraType: 'NONE', extraRuns: 0, isWicket: false, wicketType: null },
    });
    expect(chase.runs).toBe(152);
    expect(chase.completed).toBe(true);

    const rrr = computeRequiredRunRate(150, 120, 96, 20);
    expect(rrr.runsNeeded).toBe(30);
    expect(rrr.ballsRemaining).toBe(24);
    expect(rrr.requiredRunRate).toBe(7.5);
  });
});

describe('reduceInningsStats — maiden over, run-out, and badge derivation', () => {
  it('counts maiden overs and excludes run-out from bowler wickets', () => {
    const balls: PersistedBallLike[] = [
      ...Array.from({ length: 5 }, (_, i) => ({
        seq: i + 1,
        overNumber: 0,
        ballInOver: i + 1,
        isLegal: true,
        batterId: 'bat-1',
        nonStrikerId: 'bat-2',
        bowlerId: 'bowl-7',
        runsOffBat: 0,
        extraType: 'NONE' as const,
        extraRuns: 0,
        totalRuns: 0,
        isFour: false,
        isSix: false,
        isWicket: false,
        wicketType: null,
        dismissedPlayerId: null,
        scoreAfter: 0,
        wicketsAfter: 0,
      })),
      {
        seq: 6,
        overNumber: 0,
        ballInOver: 6,
        isLegal: true,
        batterId: 'bat-1',
        nonStrikerId: 'bat-2',
        bowlerId: 'bowl-7',
        runsOffBat: 0,
        extraType: 'NONE',
        extraRuns: 0,
        totalRuns: 0,
        isFour: false,
        isSix: false,
        isWicket: true,
        wicketType: 'RUN_OUT',
        dismissedPlayerId: 'bat-1',
        scoreAfter: 0,
        wicketsAfter: 1,
      },
    ];

    const stats = reduceInningsStats({
      balls,
      battingRoster,
      bowlingRoster,
      strikerId: 'bat-3',
      nonStrikerId: 'bat-2',
      currentBowlerId: 'bowl-8',
    });

    const bw7 = stats.bowling.find((b) => b.playerId === 'bowl-7');
    expect(bw7?.maidens).toBe(1);
    expect(bw7?.wickets).toBe(0); // RUN_OUT does not credit bowler
    expect(bw7?.oversFormatted).toBe('1.0');
    expect(stats.fallOfWickets).toHaveLength(1);
    expect(stats.partnership?.runs).toBe(0);
    expect(stats.partnership?.balls).toBe(0);
  });

  it('produces correct badges and respects simulator free-hit safety', () => {
    expect(buildBallBadge({ isWicket: true, extraType: 'NONE', extraRuns: 0, runsOffBat: 0, totalRuns: 0, isFour: false, isSix: false }).badgeKind).toBe('wicket');
    expect(buildBallBadge({ isWicket: false, extraType: 'NONE', extraRuns: 0, runsOffBat: 6, totalRuns: 6, isFour: false, isSix: true }).badgeLabel).toBe('6');
    expect(buildBallBadge({ isWicket: false, extraType: 'WIDE', extraRuns: 1, runsOffBat: 0, totalRuns: 1, isFour: false, isSix: false }).badgeLabel).toBe('Wd');

    for (let i = 0; i < 40; i++) {
      const d = generateSimulatedDelivery({
        overNumber: 18,
        oversLimit: 20,
        wickets: 4,
        freeHit: true,
        requiredRunRate: 12,
      });
      if (d.isWicket) {
        expect(d.wicketType).toBe('RUN_OUT');
      }
    }
  });
});

