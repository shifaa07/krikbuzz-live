import {
  calcEconomy,
  calcRunRate,
  calcStrikeRate,
  formatOvers,
  type BattingStatDTO,
  type BowlingStatDTO,
  type ExtraType,
  type FallOfWicketDTO,
  type PartnershipDTO,
  type WicketType,
} from '@krikbuzz/shared';

export interface EnginePlayer {
  id: string;
  fullName: string;
  shortName: string;
  role: 'BAT' | 'BOWL' | 'ALL' | 'WK';
  battingOrder: number;
}

export interface EngineBallInput {
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedRole?: 'STRIKER' | 'NON_STRIKER';
  fielderId?: string | null;
}

export interface PersistedBallLike {
  seq: number;
  overNumber: number;
  ballInOver: number;
  isLegal: boolean;
  batterId: string;
  nonStrikerId: string;
  bowlerId: string;
  runsOffBat: number;
  extraType: ExtraType;
  extraRuns: number;
  totalRuns: number;
  isFour: boolean;
  isSix: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  scoreAfter: number;
  wicketsAfter: number;
}

export interface InningsStateSnapshot {
  runs: number;
  wickets: number;
  legalBalls: number;
  extrasTotal: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  strikerId: string | null;
  nonStrikerId: string | null;
  currentBowlerId: string | null;
  freeHit: boolean;
  partnershipRuns: number;
  partnershipBalls: number;
  completed: boolean;
  overCompleted: boolean;
  completedOverNumber: number | null;
  nextDelivery: {
    overNumber: number;
    ballInOver: number;
    deliveryIndex: number;
    isLegal: boolean;
    runsOffBat: number;
    extraType: ExtraType;
    extraRuns: number;
    totalRuns: number;
    isFour: boolean;
    isSix: boolean;
    isWicket: boolean;
    wicketType: WicketType | null;
    dismissedPlayerId: string | null;
    scoreAfter: number;
    wicketsAfter: number;
  };
}

export function isBowlerWicket(wicketType: WicketType | null): boolean {
  if (!wicketType) return false;
  return wicketType !== 'RUN_OUT';
}

export function buildBallBadge(ball: {
  isWicket: boolean;
  extraType: ExtraType;
  extraRuns: number;
  runsOffBat: number;
  totalRuns: number;
  isFour: boolean;
  isSix: boolean;
}): { badgeLabel: string; badgeKind: 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra' } {
  if (ball.isWicket) return { badgeLabel: 'W', badgeKind: 'wicket' };
  if (ball.extraType === 'WIDE') {
    return {
      badgeLabel: ball.totalRuns > 1 ? `Wd+${ball.totalRuns - 1}` : 'Wd',
      badgeKind: 'extra',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      badgeLabel: ball.runsOffBat > 0 ? `Nb+${ball.runsOffBat}` : 'Nb',
      badgeKind: 'extra',
    };
  }
  if (ball.extraType === 'BYE') return { badgeLabel: `B${ball.extraRuns}`, badgeKind: 'extra' };
  if (ball.extraType === 'LEG_BYE') return { badgeLabel: `Lb${ball.extraRuns}`, badgeKind: 'extra' };
  if (ball.isSix) return { badgeLabel: '6', badgeKind: 'six' };
  if (ball.isFour) return { badgeLabel: '4', badgeKind: 'four' };
  if (ball.totalRuns === 0) return { badgeLabel: '0', badgeKind: 'dot' };
  return { badgeLabel: String(ball.runsOffBat), badgeKind: 'run' };
}

export function formatDismissal(
  wicketType: WicketType | null,
  bowlerShortName: string | undefined
): string {
  if (!wicketType) return 'out';
  const b = bowlerShortName || 'bowler';
  switch (wicketType) {
    case 'BOWLED':
      return `b ${b}`;
    case 'CAUGHT':
      return `c field b ${b}`;
    case 'LBW':
      return `lbw b ${b}`;
    case 'STUMPED':
      return `st wk b ${b}`;
    case 'HIT_WICKET':
      return `hit wkt b ${b}`;
    case 'RUN_OUT':
      return 'run out';
    default:
      return 'out';
  }
}

export function pickNextBowler(
  bowlingRoster: EnginePlayer[],
  previousBowlerId: string | null,
  bowlerLegalBalls: Map<string, number>,
  oversLimit: number
): string {
  const maxBallsPerBowler = Math.max(6, Math.ceil(oversLimit / 5) * 6);
  const specialists = bowlingRoster.filter((p) => p.role === 'BOWL' || p.role === 'ALL');
  const pool = specialists.length >= 5 ? specialists : bowlingRoster;

  const eligible = pool.filter(
    (p) => p.id !== previousBowlerId && (bowlerLegalBalls.get(p.id) ?? 0) < maxBallsPerBowler
  );
  if (eligible.length === 0) {
    const fallback = bowlingRoster.find((p) => p.id !== previousBowlerId);
    return fallback?.id ?? bowlingRoster[0].id;
  }

  // Rotate bowlers by fewest overs bowled first, preferring specialist bowlers
  eligible.sort((a, b) => {
    const ballsDiff = (bowlerLegalBalls.get(a.id) ?? 0) - (bowlerLegalBalls.get(b.id) ?? 0);
    if (ballsDiff !== 0) return ballsDiff;
    const roleRank = (r: EnginePlayer['role']) => (r === 'BOWL' ? 0 : r === 'ALL' ? 1 : 2);
    return roleRank(a.role) - roleRank(b.role);
  });
  return eligible[0].id;
}

/**
 * Pure deterministic ball transition function.
 * Computes the exact state after applying one delivery.
 */
export function applyDelivery(params: {
  currentInnings: {
    runs: number;
    wickets: number;
    legalBalls: number;
    extrasTotal: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
    target: number | null;
    strikerId: string;
    nonStrikerId: string;
    currentBowlerId: string;
    freeHit: boolean;
    partnershipRuns: number;
    partnershipBalls: number;
  };
  battingRoster: EnginePlayer[];
  bowlingRoster: EnginePlayer[];
  dismissedIds: Set<string>;
  bowlerLegalBalls: Map<string, number>;
  deliveriesInCurrentOver: number;
  oversLimit: number;
  input: EngineBallInput;
}): InningsStateSnapshot {
  const {
    currentInnings,
    battingRoster,
    bowlingRoster,
    dismissedIds,
    bowlerLegalBalls,
    deliveriesInCurrentOver,
    oversLimit,
    input,
  } = params;

  const overNumber = Math.floor(currentInnings.legalBalls / 6);
  const currentLegalInOver = currentInnings.legalBalls % 6;
  const isLegal = input.extraType !== 'WIDE' && input.extraType !== 'NO_BALL';

  // Enforce free-hit rule: only RUN_OUT is valid on a free hit
  const effectiveIsWicket =
    input.isWicket && (!currentInnings.freeHit || input.wicketType === 'RUN_OUT');
  const effectiveWicketType = effectiveIsWicket ? input.wicketType || 'BOWLED' : null;

  // Normalize extra runs & bat runs cleanly
  let runsOffBat = input.runsOffBat;
  let extraRuns = input.extraRuns;
  if (input.extraType === 'WIDE') {
    runsOffBat = 0;
    extraRuns = Math.max(1, extraRuns);
  } else if (input.extraType === 'NO_BALL') {
    extraRuns = Math.max(1, extraRuns);
  } else if (input.extraType === 'BYE' || input.extraType === 'LEG_BYE') {
    runsOffBat = 0;
    extraRuns = Math.max(1, extraRuns);
  } else {
    extraRuns = 0;
  }

  const totalRuns = runsOffBat + extraRuns;
  const isFour = input.extraType === 'NONE' || input.extraType === 'NO_BALL' ? runsOffBat === 4 : false;
  const isSix = input.extraType === 'NONE' || input.extraType === 'NO_BALL' ? runsOffBat === 6 : false;

  const ballInOver = isLegal ? currentLegalInOver + 1 : currentLegalInOver;
  const deliveryIndex = deliveriesInCurrentOver + 1;

  const runs = currentInnings.runs + totalRuns;
  const legalBalls = currentInnings.legalBalls + (isLegal ? 1 : 0);
  const extrasTotal = currentInnings.extrasTotal + extraRuns;
  const wides = currentInnings.wides + (input.extraType === 'WIDE' ? extraRuns : 0);
  const noBalls = currentInnings.noBalls + (input.extraType === 'NO_BALL' ? extraRuns : 0);
  const byes = currentInnings.byes + (input.extraType === 'BYE' ? extraRuns : 0);
  const legByes = currentInnings.legByes + (input.extraType === 'LEG_BYE' ? extraRuns : 0);

  const wickets = currentInnings.wickets + (effectiveIsWicket ? 1 : 0);
  const dismissedPlayerId = effectiveIsWicket
    ? input.dismissedRole === 'NON_STRIKER'
      ? currentInnings.nonStrikerId
      : currentInnings.strikerId
    : null;

  // Partnership tracking
  let partnershipRuns = currentInnings.partnershipRuns + totalRuns;
  let partnershipBalls = currentInnings.partnershipBalls + (isLegal ? 1 : 0);

  // Strike rotation for runs physically run (odd bat runs, byes, leg-byes, or extra wides > 1)
  let runsForSwap = 0;
  if (input.extraType === 'WIDE') {
    runsForSwap = Math.max(0, extraRuns - 1);
  } else if (input.extraType === 'BYE' || input.extraType === 'LEG_BYE') {
    runsForSwap = extraRuns;
  } else {
    runsForSwap = runsOffBat;
  }

  let strikerId: string | null = currentInnings.strikerId;
  let nonStrikerId: string | null = currentInnings.nonStrikerId;

  if (runsForSwap % 2 === 1) {
    const tmp = strikerId;
    strikerId = nonStrikerId;
    nonStrikerId = tmp;
  }

  // Bring in next batter if wicket fell and team is not all out
  if (effectiveIsWicket && dismissedPlayerId) {
    partnershipRuns = 0;
    partnershipBalls = 0;
    const usedIds = new Set<string>([...dismissedIds, dismissedPlayerId]);
    if (strikerId && strikerId !== dismissedPlayerId) usedIds.add(strikerId);
    if (nonStrikerId && nonStrikerId !== dismissedPlayerId) usedIds.add(nonStrikerId);
    const nextBatter = battingRoster
      .slice()
      .sort((a, b) => a.battingOrder - b.battingOrder)
      .find((p) => !usedIds.has(p.id));

    if (strikerId === dismissedPlayerId) {
      strikerId = nextBatter?.id ?? null;
    } else if (nonStrikerId === dismissedPlayerId) {
      nonStrikerId = nextBatter?.id ?? null;
    }
  }

  // Free hit flag transitions
  const freeHit =
    input.extraType === 'NO_BALL' ? true : isLegal ? false : currentInnings.freeHit;

  // Check over completion & end-of-over strike swap + bowler rotation
  const overCompleted = isLegal && legalBalls > 0 && legalBalls % 6 === 0;
  let currentBowlerId: string | null = currentInnings.currentBowlerId;
  const maxLegalBalls = oversLimit * 6;
  const chaseWon = currentInnings.target !== null && runs >= currentInnings.target;
  const allOut = wickets >= 10 || (effectiveIsWicket && (!strikerId || !nonStrikerId));
  const oversExhausted = legalBalls >= maxLegalBalls;
  const completed = chaseWon || allOut || oversExhausted;

  if (overCompleted && !completed) {
    const tmp = strikerId;
    strikerId = nonStrikerId;
    nonStrikerId = tmp;

    const updatedBowlerBalls = new Map(bowlerLegalBalls);
    updatedBowlerBalls.set(
      currentInnings.currentBowlerId,
      (updatedBowlerBalls.get(currentInnings.currentBowlerId) ?? 0) + 1
    );
    currentBowlerId = pickNextBowler(
      bowlingRoster,
      currentInnings.currentBowlerId,
      updatedBowlerBalls,
      oversLimit
    );
  }

  return {
    runs,
    wickets,
    legalBalls,
    extrasTotal,
    wides,
    noBalls,
    byes,
    legByes,
    strikerId,
    nonStrikerId,
    currentBowlerId,
    freeHit,
    partnershipRuns,
    partnershipBalls,
    completed,
    overCompleted,
    completedOverNumber: overCompleted ? overNumber : null,
    nextDelivery: {
      overNumber,
      ballInOver,
      deliveryIndex,
      isLegal,
      runsOffBat,
      extraType: input.extraType,
      extraRuns,
      totalRuns,
      isFour,
      isSix,
      isWicket: effectiveIsWicket,
      wicketType: effectiveWicketType,
      dismissedPlayerId,
      scoreAfter: runs,
      wicketsAfter: wickets,
    },
  };
}

/**
 * Derive authoritative batting, bowling, fall-of-wickets, and partnership stats
 * strictly from the persisted ball sequence so UI counters can never drift.
 */
export function reduceInningsStats(params: {
  balls: PersistedBallLike[];
  battingRoster: EnginePlayer[];
  bowlingRoster: EnginePlayer[];
  strikerId: string | null;
  nonStrikerId: string | null;
  currentBowlerId: string | null;
}): {
  batting: BattingStatDTO[];
  bowling: BowlingStatDTO[];
  fallOfWickets: FallOfWicketDTO[];
  partnership: PartnershipDTO | null;
  bowlerLegalBalls: Map<string, number>;
  dismissedIds: Set<string>;
} {
  const { balls, battingRoster, bowlingRoster, strikerId, nonStrikerId, currentBowlerId } = params;
  const batById = new Map(battingRoster.map((p) => [p.id, p]));
  const bowlById = new Map(bowlingRoster.map((p) => [p.id, p]));

  interface BatAcc {
    player: EnginePlayer;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    isOut: boolean;
    dismissalText: string | null;
    appearedOrder: number;
  }

  interface BowlAcc {
    player: EnginePlayer;
    legalBalls: number;
    maidens: number;
    runsConceded: number;
    wickets: number;
    appearedOrder: number;
  }

  const batMap = new Map<string, BatAcc>();
  const bowlMap = new Map<string, BowlAcc>();
  const overBowlerRuns = new Map<string, { bowlerId: string; runsCharged: number; legalBalls: number }>();
  const fallOfWickets: FallOfWicketDTO[] = [];
  const dismissedIds = new Set<string>();

  let appearanceSeq = 0;
  let partnershipRuns = 0;
  let partnershipBalls = 0;

  const ensureBatter = (id: string | null) => {
    if (!id) return null;
    let acc = batMap.get(id);
    if (!acc) {
      const p = batById.get(id);
      if (!p) return null;
      acc = {
        player: p,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissalText: null,
        appearedOrder: appearanceSeq++,
      };
      batMap.set(id, acc);
    }
    return acc;
  };

  const ensureBowler = (id: string | null) => {
    if (!id) return null;
    let acc = bowlMap.get(id);
    if (!acc) {
      const p = bowlById.get(id);
      if (!p) return null;
      acc = {
        player: p,
        legalBalls: 0,
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        appearedOrder: appearanceSeq++,
      };
      bowlMap.set(id, acc);
    }
    return acc;
  };

  for (const ball of balls) {
    const batter = ensureBatter(ball.batterId);
    ensureBatter(ball.nonStrikerId);
    const bowler = ensureBowler(ball.bowlerId);

    if (batter) {
      // Wide does not count as a ball faced by the batter
      if (ball.extraType !== 'WIDE') {
        batter.balls += 1;
      }
      batter.runs += ball.runsOffBat;
      if (ball.isFour) batter.fours += 1;
      if (ball.isSix) batter.sixes += 1;
    }

    const runsChargedToBowler =
      ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE' ? 0 : ball.totalRuns;

    if (bowler) {
      if (ball.isLegal) bowler.legalBalls += 1;
      bowler.runsConceded += runsChargedToBowler;
      if (ball.isWicket && isBowlerWicket(ball.wicketType)) {
        bowler.wickets += 1;
      }

      const overKey = `${ball.overNumber}:${ball.bowlerId}`;
      const ov = overBowlerRuns.get(overKey) ?? {
        bowlerId: ball.bowlerId,
        runsCharged: 0,
        legalBalls: 0,
      };
      ov.runsCharged += runsChargedToBowler;
      if (ball.isLegal) ov.legalBalls += 1;
      overBowlerRuns.set(overKey, ov);
    }

    partnershipRuns += ball.totalRuns;
    if (ball.isLegal) partnershipBalls += 1;

    if (ball.isWicket && ball.dismissedPlayerId) {
      dismissedIds.add(ball.dismissedPlayerId);
      const dismissedAcc = ensureBatter(ball.dismissedPlayerId);
      if (dismissedAcc) {
        dismissedAcc.isOut = true;
        dismissedAcc.dismissalText = formatDismissal(
          ball.wicketType,
          bowlById.get(ball.bowlerId)?.shortName
        );
      }
      fallOfWickets.push({
        wicketNumber: ball.wicketsAfter,
        scoreAtFall: ball.scoreAfter,
        oversAtFall: formatOvers(ball.overNumber * 6 + ball.ballInOver),
        dismissedPlayerId: ball.dismissedPlayerId,
        dismissedPlayerName: batById.get(ball.dismissedPlayerId)?.fullName ?? 'Batter',
      });
      partnershipRuns = 0;
      partnershipBalls = 0;
    }
  }

  // Ensure current crease batters & active bowler appear even before facing/bowling
  ensureBatter(strikerId);
  ensureBatter(nonStrikerId);
  ensureBowler(currentBowlerId);

  // Tally maiden overs
  for (const ov of overBowlerRuns.values()) {
    if (ov.legalBalls === 6 && ov.runsCharged === 0) {
      const b = bowlMap.get(ov.bowlerId);
      if (b) b.maidens += 1;
    }
  }

  const batting: BattingStatDTO[] = Array.from(batMap.values())
    .sort((a, b) => a.appearedOrder - b.appearedOrder)
    .map((acc) => ({
      playerId: acc.player.id,
      fullName: acc.player.fullName,
      shortName: acc.player.shortName,
      battingOrder: acc.player.battingOrder,
      runs: acc.runs,
      balls: acc.balls,
      fours: acc.fours,
      sixes: acc.sixes,
      strikeRate: calcStrikeRate(acc.runs, acc.balls),
      isStriker: acc.player.id === strikerId && !acc.isOut,
      isNonStriker: acc.player.id === nonStrikerId && !acc.isOut,
      isOut: acc.isOut,
      dismissalText: acc.dismissalText,
    }));

  const bowling: BowlingStatDTO[] = Array.from(bowlMap.values())
    .sort((a, b) => a.appearedOrder - b.appearedOrder)
    .map((acc) => ({
      playerId: acc.player.id,
      fullName: acc.player.fullName,
      shortName: acc.player.shortName,
      legalBalls: acc.legalBalls,
      oversFormatted: formatOvers(acc.legalBalls),
      maidens: acc.maidens,
      runsConceded: acc.runsConceded,
      wickets: acc.wickets,
      economy: calcEconomy(acc.runsConceded, acc.legalBalls),
      isCurrentBowler: acc.player.id === currentBowlerId,
    }));

  const bowlerLegalBalls = new Map<string, number>();
  for (const [id, acc] of bowlMap.entries()) {
    bowlerLegalBalls.set(id, acc.legalBalls);
  }

  const s1 = strikerId ? batById.get(strikerId) : undefined;
  const s2 = nonStrikerId ? batById.get(nonStrikerId) : undefined;
  const partnership: PartnershipDTO | null =
    s1 && s2
      ? {
          batter1Name: s1.fullName,
          batter2Name: s2.fullName,
          runs: partnershipRuns,
          balls: partnershipBalls,
        }
      : null;

  return { batting, bowling, fallOfWickets, partnership, bowlerLegalBalls, dismissedIds };
}

export function computeRequiredRunRate(
  target: number | null,
  runs: number,
  legalBalls: number,
  oversLimit: number
): { runsNeeded: number | null; ballsRemaining: number | null; requiredRunRate: number | null } {
  if (target === null) {
    return { runsNeeded: null, ballsRemaining: null, requiredRunRate: null };
  }
  const runsNeeded = Math.max(0, target - runs);
  const ballsRemaining = Math.max(0, oversLimit * 6 - legalBalls);
  if (runsNeeded === 0) {
    return { runsNeeded: 0, ballsRemaining, requiredRunRate: 0 };
  }
  return {
    runsNeeded,
    ballsRemaining,
    requiredRunRate: calcRunRate(runsNeeded, ballsRemaining),
  };
}

