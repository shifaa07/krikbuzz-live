import {
  calcRunRate,
  formatOvers,
  PREDICTION_OPTIONS,
  type BallEventDTO,
  type FullScorecardDTO,
  type InningsSummaryDTO,
  type MatchDTO,
  type MatchSnapshotDTO,
  type OpenPredictionWindowDTO,
  type PredictionKind,
} from '@krikbuzz/shared';
import {
  BallModel,
  CommentaryModel,
  InningsModel,
  MatchModel,
  PlayerModel,
  TeamModel,
  type IBall,
  type ICommentary,
  type IMatch,
  type IPlayer,
  type ITeam,
} from '../../models/index.js';
import { redis, isRedisAvailable } from '../../config/redis.js';
import { AppError } from '../../middleware/error-handler.js';
import {
  buildBallBadge,
  computeRequiredRunRate,
  reduceInningsStats,
  type EnginePlayer,
  type PersistedBallLike,
} from '../cricket/engine.js';

const SNAPSHOT_TTL_SEC = 5;

function cacheKey(matchId: string): string {
  return `snap:${matchId}`;
}

export async function invalidateMatchCache(matchId: string): Promise<void> {
  if (!isRedisAvailable()) return;
  try {
    await redis.del(cacheKey(matchId));
  } catch {
    // Non-fatal
  }
}

export async function getMatchViewerCount(matchId: string): Promise<number> {
  if (!isRedisAvailable()) return 1;
  try {
    const val = await redis.get(`presence:${matchId}`);
    return val ? Math.max(0, parseInt(val, 10) || 0) : 0;
  } catch {
    return 0;
  }
}

interface HydratedMatch {
  match: IMatch;
  teamA: ITeam;
  teamB: ITeam;
  teamAPlayers: IPlayer[];
  teamBPlayers: IPlayer[];
  tossWinner: ITeam | null;
}

function toEnginePlayers(players: IPlayer[]): EnginePlayer[] {
  return players.map((p) => ({
    id: p._id,
    fullName: p.fullName,
    shortName: p.shortName,
    role: p.role,
    battingOrder: p.battingOrder,
  }));
}

function buildTossSummary(h: HydratedMatch): string {
  if (!h.tossWinner || !h.match.tossDecision) return 'TOSS PENDING';
  return `${h.tossWinner.name} OPTED TO ${h.match.tossDecision}`;
}

function toMatchDTO(h: HydratedMatch): MatchDTO {
  return {
    id: h.match._id,
    slug: h.match.slug,
    seriesName: h.match.seriesName,
    format: h.match.format,
    oversLimit: h.match.oversLimit,
    venue: h.match.venue,
    scheduledAt: new Date(h.match.scheduledAt).toISOString(),
    status: h.match.status,
    cycleNumber: h.match.cycleNumber,
    teamA: {
      id: h.teamA._id,
      code: h.teamA.code,
      name: h.teamA.name,
      shortName: h.teamA.shortName,
      flagCode: h.teamA.flagCode,
      primaryHex: h.teamA.primaryHex,
      secondaryHex: h.teamA.secondaryHex,
      accentHex: h.teamA.accentHex,
    },
    teamB: {
      id: h.teamB._id,
      code: h.teamB.code,
      name: h.teamB.name,
      shortName: h.teamB.shortName,
      flagCode: h.teamB.flagCode,
      primaryHex: h.teamB.primaryHex,
      secondaryHex: h.teamB.secondaryHex,
      accentHex: h.teamB.accentHex,
    },
    tossWinnerTeamId: h.match.tossWinnerTeamId,
    tossDecision: h.match.tossDecision,
    tossSummary: buildTossSummary(h),
    currentInningsNumber: h.match.currentInningsNumber,
    lastSeq: h.match.lastSeq,
    simEnabled: h.match.simEnabled,
    simIntervalMs: h.match.simIntervalMs,
    resultText: h.match.resultText,
  };
}

function mapBallToDTO(
  b: IBall,
  inningsNumber: number,
  playerById: Map<string, EnginePlayer>,
  commentaryByBallId: Map<string, ICommentary>
): BallEventDTO {
  const badge = buildBallBadge(b);
  const comm = commentaryByBallId.get(b._id);
  return {
    id: b._id,
    matchId: b.matchId,
    cycleNumber: b.cycleNumber,
    inningsId: b.inningsId,
    inningsNumber,
    seq: b.seq,
    overNumber: b.overNumber,
    ballInOver: b.ballInOver,
    overLabel: `${b.overNumber}.${b.ballInOver}`,
    isLegal: b.isLegal,
    batterId: b.batterId,
    batterName: playerById.get(b.batterId)?.fullName ?? 'Batter',
    nonStrikerId: b.nonStrikerId,
    bowlerId: b.bowlerId,
    bowlerName: playerById.get(b.bowlerId)?.fullName ?? 'Bowler',
    runsOffBat: b.runsOffBat,
    extraType: b.extraType,
    extraRuns: b.extraRuns,
    totalRuns: b.totalRuns,
    isFour: b.isFour,
    isSix: b.isSix,
    isWicket: b.isWicket,
    wicketType: b.wicketType,
    dismissedPlayerId: b.dismissedPlayerId,
    dismissedPlayerName: b.dismissedPlayerId
      ? (playerById.get(b.dismissedPlayerId)?.fullName ?? 'Batter')
      : null,
    scoreAfter: b.scoreAfter,
    wicketsAfter: b.wicketsAfter,
    badgeLabel: badge.badgeLabel,
    badgeKind: badge.badgeKind,
    commentary: comm ? { text: comm.text, source: comm.source } : null,
    createdAt: new Date(b.createdAt).toISOString(),
  };
}

async function loadCommentariesForBalls(ballIds: string[]): Promise<Map<string, ICommentary>> {
  if (ballIds.length === 0) return new Map();
  const rows = await CommentaryModel.find({ ballId: { $in: ballIds } }).lean();
  return new Map(rows.map((c) => [c.ballId, c]));
}

export function computeOpenPredictionWindow(params: {
  matchStatus: string;
  oversLimit: number;
  inningsNumber: number;
  legalBalls: number;
  completed: boolean;
}): OpenPredictionWindowDTO | null {
  if (params.matchStatus !== 'LIVE' || params.completed) {
    return null;
  }
  const currentOver = Math.floor(params.legalBalls / 6);
  const ballInOver = params.legalBalls % 6;
  const targetOverNumber = currentOver + 1;

  if (targetOverNumber >= params.oversLimit) {
    return {
      inningsNumber: params.inningsNumber,
      targetOverNumber,
      overDisplay: targetOverNumber + 1,
      isOpen: false,
      lockReason: 'Final over in progress — no next over window',
      ballsUntilLock: 0,
      categories: [],
    };
  }

  const kinds: PredictionKind[] = ['OVER_RUNS_BUCKET'];
  return {
    inningsNumber: params.inningsNumber,
    targetOverNumber,
    overDisplay: targetOverNumber + 1,
    isOpen: true,
    lockReason: null,
    ballsUntilLock: Math.max(1, 6 - ballInOver),
    categories: kinds.map((kind) => ({
      kind,
      title: PREDICTION_OPTIONS[kind].title,
      options: PREDICTION_OPTIONS[kind].options,
    })),
  };
}

export async function loadHydratedMatch(matchId: string): Promise<HydratedMatch> {
  const match = await MatchModel.findById(matchId).lean();
  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match "${matchId}" not found`);
  }

  const [teamA, teamB, teamAPlayers, teamBPlayers] = await Promise.all([
    TeamModel.findById(match.teamAId).lean(),
    TeamModel.findById(match.teamBId).lean(),
    PlayerModel.find({ teamId: match.teamAId }).sort({ battingOrder: 1 }).lean(),
    PlayerModel.find({ teamId: match.teamBId }).sort({ battingOrder: 1 }).lean(),
  ]);

  if (!teamA || !teamB) {
    throw new AppError(500, 'MATCH_DATA_CORRUPT', `Teams missing for match "${matchId}"`);
  }

  const tossWinner =
    match.tossWinnerTeamId === teamA._id
      ? teamA
      : match.tossWinnerTeamId === teamB._id
        ? teamB
        : null;

  return { match, teamA, teamB, teamAPlayers, teamBPlayers, tossWinner };
}

export async function listMatches(): Promise<MatchDTO[]> {
  const matches = await MatchModel.find().sort({ createdAt: 1 }).lean();
  const hydrated = await Promise.all(matches.map((m) => loadHydratedMatch(m._id)));
  return hydrated.map(toMatchDTO);
}

export async function buildMatchSnapshot(
  matchId: string,
  options?: { bypassCache?: boolean }
): Promise<MatchSnapshotDTO> {
  if (!options?.bypassCache && isRedisAvailable()) {
    try {
      const cached = await redis.get(cacheKey(matchId));
      if (cached) {
        const parsed = JSON.parse(cached) as MatchSnapshotDTO;
        parsed.viewerCount = await getMatchViewerCount(matchId);
        return parsed;
      }
    } catch {
      // Cache read miss
    }
  }

  const h = await loadHydratedMatch(matchId);
  const { match, teamA, teamB } = h;
  const engA = toEnginePlayers(h.teamAPlayers);
  const engB = toEnginePlayers(h.teamBPlayers);
  const playerById = new Map<string, EnginePlayer>([...engA, ...engB].map((p) => [p.id, p]));
  const teamById = new Map<string, ITeam>([
    [teamA._id, teamA],
    [teamB._id, teamB],
  ]);

  const [inningsRows, allBalls] = await Promise.all([
    InningsModel.find({ matchId: match._id, cycleNumber: match.cycleNumber })
      .sort({ inningsNumber: 1 })
      .lean(),
    BallModel.find({ matchId: match._id, cycleNumber: match.cycleNumber })
      .sort({ seq: 1 })
      .lean(),
  ]);

  const ballsByInnings = new Map<string, IBall[]>();
  for (const b of allBalls) {
    const arr = ballsByInnings.get(b.inningsId) ?? [];
    arr.push(b);
    ballsByInnings.set(b.inningsId, arr);
  }

  const inningsSummaries: InningsSummaryDTO[] = inningsRows.map((inn) => {
    const rrr = computeRequiredRunRate(inn.target, inn.runs, inn.legalBalls, match.oversLimit);
    return {
      id: inn._id,
      inningsNumber: inn.inningsNumber,
      battingTeamId: inn.battingTeamId,
      battingTeamCode: teamById.get(inn.battingTeamId)?.code ?? '',
      bowlingTeamId: inn.bowlingTeamId,
      bowlingTeamCode: teamById.get(inn.bowlingTeamId)?.code ?? '',
      runs: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      oversFormatted: formatOvers(inn.legalBalls),
      runRate: calcRunRate(inn.runs, inn.legalBalls),
      requiredRunRate: rrr.requiredRunRate,
      target: inn.target,
      runsNeeded: rrr.runsNeeded,
      ballsRemaining: rrr.ballsRemaining,
      extrasTotal: inn.extrasTotal,
      wides: inn.wides,
      noBalls: inn.noBalls,
      byes: inn.byes,
      legByes: inn.legByes,
      strikerId: inn.strikerId,
      nonStrikerId: inn.nonStrikerId,
      currentBowlerId: inn.currentBowlerId,
      freeHit: inn.freeHit,
      partnershipRuns: inn.partnershipRuns,
      partnershipBalls: inn.partnershipBalls,
      completed: inn.completed,
    };
  });

  const currentInnRow =
    inningsRows.find((i) => i.inningsNumber === match.currentInningsNumber) ??
    inningsRows[inningsRows.length - 1];

  let activeBatters: MatchSnapshotDTO['activeBatters'] = [];
  let activeBowlers: MatchSnapshotDTO['activeBowlers'] = [];
  let partnership: MatchSnapshotDTO['partnership'] = null;
  let openPredictionWindow: OpenPredictionWindowDTO | null = null;

  if (currentInnRow) {
    const innBalls = (ballsByInnings.get(currentInnRow._id) ?? []) as PersistedBallLike[];
    const battingRoster = currentInnRow.battingTeamId === teamA._id ? engA : engB;
    const bowlingRoster = currentInnRow.bowlingTeamId === teamA._id ? engA : engB;

    const stats = reduceInningsStats({
      balls: innBalls,
      battingRoster,
      bowlingRoster,
      strikerId: currentInnRow.strikerId,
      nonStrikerId: currentInnRow.nonStrikerId,
      currentBowlerId: currentInnRow.currentBowlerId,
    });

    const crease = stats.batting.filter((b) => b.isStriker || b.isNonStriker);
    const others = stats.batting.filter((b) => !b.isStriker && !b.isNonStriker).slice(-1);
    activeBatters = [...others, ...crease].sort((a, b) => a.battingOrder - b.battingOrder);

    const curBowler = stats.bowling.filter((b) => b.isCurrentBowler);
    const otherBowlers = stats.bowling.filter((b) => !b.isCurrentBowler).slice(-2);
    activeBowlers = [...curBowler, ...otherBowlers].slice(0, 3);

    partnership = stats.partnership;
    openPredictionWindow = computeOpenPredictionWindow({
      matchStatus: match.status,
      oversLimit: match.oversLimit,
      inningsNumber: currentInnRow.inningsNumber,
      legalBalls: currentInnRow.legalBalls,
      completed: currentInnRow.completed,
    });
  }

  const inningsNumberById = new Map(inningsRows.map((i) => [i._id, i.inningsNumber]));
  const recentSlice = allBalls.slice(-12);
  const commentaryMap = await loadCommentariesForBalls(recentSlice.map((b) => b._id));
  const recentBalls = recentSlice.map((b) =>
    mapBallToDTO(b, inningsNumberById.get(b.inningsId) ?? 1, playerById, commentaryMap)
  );

  const snapshot: MatchSnapshotDTO = {
    match: toMatchDTO(h),
    innings: inningsSummaries,
    activeBatters,
    activeBowlers,
    recentBalls,
    partnership,
    viewerCount: await getMatchViewerCount(matchId),
    openPredictionWindow,
    serverTime: new Date().toISOString(),
  };

  if (isRedisAvailable()) {
    try {
      await redis.set(cacheKey(matchId), JSON.stringify(snapshot), 'EX', SNAPSHOT_TTL_SEC);
    } catch {
      // Non-fatal
    }
  }

  return snapshot;
}

export async function buildFullScorecard(matchId: string): Promise<FullScorecardDTO> {
  const h = await loadHydratedMatch(matchId);
  const { match, teamA, teamB } = h;
  const engA = toEnginePlayers(h.teamAPlayers);
  const engB = toEnginePlayers(h.teamBPlayers);
  const teamById = new Map<string, ITeam>([
    [teamA._id, teamA],
    [teamB._id, teamB],
  ]);

  const inningsRows = await InningsModel.find({
    matchId: match._id,
    cycleNumber: match.cycleNumber,
  })
    .sort({ inningsNumber: 1 })
    .lean();

  const result: FullScorecardDTO['innings'] = [];

  for (const inn of inningsRows) {
    const innBalls = (await BallModel.find({ inningsId: inn._id })
      .sort({ seq: 1 })
      .lean()) as PersistedBallLike[];

    const battingRoster = inn.battingTeamId === teamA._id ? engA : engB;
    const bowlingRoster = inn.bowlingTeamId === teamA._id ? engA : engB;

    const stats = reduceInningsStats({
      balls: innBalls,
      battingRoster,
      bowlingRoster,
      strikerId: inn.strikerId,
      nonStrikerId: inn.nonStrikerId,
      currentBowlerId: inn.currentBowlerId,
    });

    const rrr = computeRequiredRunRate(inn.target, inn.runs, inn.legalBalls, match.oversLimit);
    result.push({
      summary: {
        id: inn._id,
        inningsNumber: inn.inningsNumber,
        battingTeamId: inn.battingTeamId,
        battingTeamCode: teamById.get(inn.battingTeamId)?.code ?? '',
        bowlingTeamId: inn.bowlingTeamId,
        bowlingTeamCode: teamById.get(inn.bowlingTeamId)?.code ?? '',
        runs: inn.runs,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        oversFormatted: formatOvers(inn.legalBalls),
        runRate: calcRunRate(inn.runs, inn.legalBalls),
        requiredRunRate: rrr.requiredRunRate,
        target: inn.target,
        runsNeeded: rrr.runsNeeded,
        ballsRemaining: rrr.ballsRemaining,
        extrasTotal: inn.extrasTotal,
        wides: inn.wides,
        noBalls: inn.noBalls,
        byes: inn.byes,
        legByes: inn.legByes,
        strikerId: inn.strikerId,
        nonStrikerId: inn.nonStrikerId,
        currentBowlerId: inn.currentBowlerId,
        freeHit: inn.freeHit,
        partnershipRuns: inn.partnershipRuns,
        partnershipBalls: inn.partnershipBalls,
        completed: inn.completed,
      },
      batting: stats.batting,
      bowling: stats.bowling,
      fallOfWickets: stats.fallOfWickets,
    });
  }

  return { match: toMatchDTO(h), innings: result };
}

export async function getReplayBalls(params: {
  matchId: string;
  cycleNumber?: number;
  fromSeq: number;
  limit: number;
}): Promise<{
  matchId: string;
  cycleNumber: number;
  currentSeq: number;
  balls: BallEventDTO[];
  hasMore: boolean;
}> {
  const h = await loadHydratedMatch(params.matchId);
  const playerById = new Map<string, EnginePlayer>(
    [...toEnginePlayers(h.teamAPlayers), ...toEnginePlayers(h.teamBPlayers)].map((p) => [p.id, p])
  );
  const targetCycle = params.cycleNumber ?? h.match.cycleNumber;
  const clampedLimit = Math.min(100, Math.max(1, params.limit));

  const inningsRows = await InningsModel.find({
    matchId: h.match._id,
    cycleNumber: targetCycle,
  })
    .select('_id inningsNumber')
    .lean();
  const inningsNumberById = new Map(inningsRows.map((i) => [i._id, i.inningsNumber]));

  const rows = await BallModel.find({
    matchId: h.match._id,
    cycleNumber: targetCycle,
    seq: { $gt: params.fromSeq },
  })
    .sort({ seq: 1 })
    .limit(clampedLimit + 1)
    .lean();

  const hasMore = rows.length > clampedLimit;
  const slice = rows.slice(0, clampedLimit);
  const commentaryMap = await loadCommentariesForBalls(slice.map((b) => b._id));

  return {
    matchId: h.match._id,
    cycleNumber: targetCycle,
    currentSeq: h.match.lastSeq,
    balls: slice.map((b) =>
      mapBallToDTO(b, inningsNumberById.get(b.inningsId) ?? 1, playerById, commentaryMap)
    ),
    hasMore,
  };
}

export async function getCommentaryFeed(params: {
  matchId: string;
  limit: number;
  beforeSeq?: number;
}): Promise<BallEventDTO[]> {
  const h = await loadHydratedMatch(params.matchId);
  const playerById = new Map<string, EnginePlayer>(
    [...toEnginePlayers(h.teamAPlayers), ...toEnginePlayers(h.teamBPlayers)].map((p) => [p.id, p])
  );
  const inningsRows = await InningsModel.find({
    matchId: h.match._id,
    cycleNumber: h.match.cycleNumber,
  })
    .select('_id inningsNumber')
    .lean();
  const inningsNumberById = new Map(inningsRows.map((i) => [i._id, i.inningsNumber]));

  const filter: Record<string, unknown> = {
    matchId: h.match._id,
    cycleNumber: h.match.cycleNumber,
  };
  if (params.beforeSeq) {
    filter.seq = { $lt: params.beforeSeq };
  }

  const rows = await BallModel.find(filter)
    .sort({ seq: -1 })
    .limit(Math.min(80, Math.max(1, params.limit)))
    .lean();

  const commentaryMap = await loadCommentariesForBalls(rows.map((b) => b._id));
  return rows.map((b) =>
    mapBallToDTO(b, inningsNumberById.get(b.inningsId) ?? 1, playerById, commentaryMap)
  );
}

export async function buildGroundedFactSheet(matchId: string) {
  const scorecard = await buildFullScorecard(matchId);
  const recentBalls = await getCommentaryFeed({ matchId, limit: 20 });
  const latest = scorecard.innings[scorecard.innings.length - 1];
  const currentBattingTeam =
    latest && latest.summary.battingTeamId === scorecard.match.teamA.id
      ? scorecard.match.teamA.name
      : scorecard.match.teamB.name;

  const topBatterObj = latest?.batting.slice().sort((a, b) => b.runs - a.runs)[0];
  const topBowlerObj = latest?.bowling
    .slice()
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0];

  const scoreLine = latest
    ? `${currentBattingTeam} ${latest.summary.runs}/${latest.summary.wickets} in ${latest.summary.oversFormatted} overs (CRR ${latest.summary.runRate.toFixed(2)}${latest.summary.target !== null ? `, Target ${latest.summary.target}, Need ${latest.summary.runsNeeded} off ${latest.summary.ballsRemaining} balls, RRR ${latest.summary.requiredRunRate?.toFixed(2)}` : ''})`
    : 'Match has not started yet';

  const activePair = latest?.batting.filter((b) => b.isStriker || b.isNonStriker) ?? [];
  const partnershipStr =
    activePair.length === 2 && latest
      ? `${activePair[0].fullName} & ${activePair[1].fullName}: ${latest.summary.partnershipRuns} runs (${latest.summary.partnershipBalls} balls)`
      : '';

  const topBatterStr = topBatterObj
    ? `${topBatterObj.fullName} ${topBatterObj.runs}${topBatterObj.isOut ? '' : '*'} (${topBatterObj.balls} balls, ${topBatterObj.fours}x4, ${topBatterObj.sixes}x6, SR ${topBatterObj.strikeRate})`
    : 'No batting figures recorded yet';

  const topBowlerStr = topBowlerObj
    ? `${topBowlerObj.fullName} ${topBowlerObj.wickets}/${topBowlerObj.runsConceded} (${topBowlerObj.oversFormatted} ov, Econ ${topBowlerObj.economy})`
    : 'No bowling figures recorded yet';

  const lastBall = recentBalls[0]
    ? `Over ${recentBalls[0].overLabel}: ${recentBalls[0].batterName} vs ${recentBalls[0].bowlerName} — ${recentBalls[0].badgeLabel}${recentBalls[0].commentary ? ` (${recentBalls[0].commentary.text})` : ''}`
    : 'No deliveries bowled yet';

  const factSheet = {
    match: {
      id: scorecard.match.id,
      series: scorecard.match.seriesName,
      teams: `${scorecard.match.teamA.name} vs ${scorecard.match.teamB.name}`,
      venue: scorecard.match.venue,
      status: scorecard.match.status,
      toss: scorecard.match.tossSummary,
      resultText: scorecard.match.resultText,
      cycleNumber: scorecard.match.cycleNumber,
      seq: scorecard.match.lastSeq,
    },
    innings: scorecard.innings.map((i) => ({
      inningsNumber: i.summary.inningsNumber,
      battingTeam: i.summary.battingTeamCode,
      score: `${i.summary.runs}/${i.summary.wickets}`,
      overs: i.summary.oversFormatted,
      runRate: i.summary.runRate,
      target: i.summary.target,
      extras: i.summary.extrasTotal,
      batting: i.batting.map((b) => ({
        name: b.fullName,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        sr: b.strikeRate,
        out: b.isOut ? b.dismissalText : 'not out',
      })),
      bowling: i.bowling.map((b) => ({
        name: b.fullName,
        overs: b.oversFormatted,
        maidens: b.maidens,
        runs: b.runsConceded,
        wickets: b.wickets,
        econ: b.economy,
      })),
      fallOfWickets: i.fallOfWickets.map(
        (f) => `${f.wicketNumber}-${f.scoreAtFall} (${f.dismissedPlayerName}, ${f.oversAtFall})`
      ),
    })),
    recentBalls: recentBalls.slice(0, 12).map((b) => ({
      seq: b.seq,
      over: b.overLabel,
      batter: b.batterName,
      bowler: b.bowlerName,
      outcome: b.badgeLabel,
      runs: b.totalRuns,
      wicket: b.isWicket ? b.wicketType : null,
      commentary: b.commentary?.text ?? null,
    })),
  };

  return {
    groundedBallSeq: scorecard.match.lastSeq,
    factSheetJson: JSON.stringify(factSheet),
    fallbackFacts: {
      matchHeader: `${scorecard.match.teamA.name} vs ${scorecard.match.teamB.name} (${scorecard.match.seriesName})`,
      scoreLine,
      topBatter: topBatterStr,
      topBowler: topBowlerStr,
      partnership: partnershipStr,
      lastBall,
      recentHighlights: recentBalls.slice(0, 5).map((b) => `Over ${b.overLabel}: ${b.badgeLabel}`),
    },
  };
}
