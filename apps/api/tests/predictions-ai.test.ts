import { describe, expect, it } from 'vitest';
import {
  assignTiedRanks,
  evaluatePredictionChoice,
} from '../src/modules/predictions/predictions.service.js';
import {
  buildFallbackCommentary,
  buildFallbackGroundedAnswer,
  classifyCricketQuestion,
  OUT_OF_SCOPE_REPLY,
  runFastModeration,
} from '../src/modules/ai/gemini.service.js';

describe('Phase 4 Prediction scoring engine (Exact 10 / Adjacent 3 / Incorrect 0)', () => {
  it('scores OVER_RUNS_BUCKET exact = 10, adjacent = 3, incorrect = 0', () => {
    // 0-5 actual (4 runs)
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '0-5', { runsInOver: 4, wicketsInOver: 0, foursInOver: 1, sixesInOver: 0 })
    ).toMatchObject({ outcome: 'EXACT', won: true, isExact: true, pointsAwarded: 10, actualBucket: '0-5' });
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '6-10', { runsInOver: 4, wicketsInOver: 0, foursInOver: 1, sixesInOver: 0 })
    ).toMatchObject({ outcome: 'ADJACENT', won: true, isExact: false, pointsAwarded: 3, actualBucket: '0-5' });
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '11+', { runsInOver: 4, wicketsInOver: 0, foursInOver: 1, sixesInOver: 0 })
    ).toMatchObject({ outcome: 'INCORRECT', won: false, isExact: false, pointsAwarded: 0, actualBucket: '0-5' });

    // 6-10 actual (8 runs)
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '6-10', { runsInOver: 8, wicketsInOver: 0, foursInOver: 1, sixesInOver: 0 })
    ).toMatchObject({ outcome: 'EXACT', pointsAwarded: 10, actualBucket: '6-10' });
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '0-5', { runsInOver: 8, wicketsInOver: 0, foursInOver: 1, sixesInOver: 0 })
    ).toMatchObject({ outcome: 'ADJACENT', pointsAwarded: 3, actualBucket: '6-10' });
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '11+', { runsInOver: 8, wicketsInOver: 0, foursInOver: 1, sixesInOver: 0 })
    ).toMatchObject({ outcome: 'ADJACENT', pointsAwarded: 3, actualBucket: '6-10' });

    // 11+ actual (16 runs including extras)
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '11+', { runsInOver: 16, wicketsInOver: 0, foursInOver: 2, sixesInOver: 1 })
    ).toMatchObject({ outcome: 'EXACT', pointsAwarded: 10, actualBucket: '11+' });
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '6-10', { runsInOver: 16, wicketsInOver: 0, foursInOver: 2, sixesInOver: 1 })
    ).toMatchObject({ outcome: 'ADJACENT', pointsAwarded: 3, actualBucket: '11+' });
    expect(
      evaluatePredictionChoice('OVER_RUNS_BUCKET', '0-5', { runsInOver: 16, wicketsInOver: 0, foursInOver: 2, sixesInOver: 1 })
    ).toMatchObject({ outcome: 'INCORRECT', pointsAwarded: 0, actualBucket: '11+' });
  });

  it('assigns standard competition ranks (1, 1, 3, 4) for tied leaderboard rows', () => {
    const ranked = assignTiedRanks([
      { userId: 'u1', totalPoints: 20, correctCount: 2 },
      { userId: 'u2', totalPoints: 20, correctCount: 2 },
      { userId: 'u3', totalPoints: 13, correctCount: 1 },
      { userId: 'u4', totalPoints: 3, correctCount: 0 },
    ]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3, 4]);
  });

  it('still evaluates WICKET_IN_OVER and BOUNDARY_IN_OVER cleanly', () => {
    expect(
      evaluatePredictionChoice('WICKET_IN_OVER', 'YES', { runsInOver: 4, wicketsInOver: 1, foursInOver: 1, sixesInOver: 0 }).pointsAwarded
    ).toBe(10);
    expect(
      evaluatePredictionChoice('BOUNDARY_IN_OVER', 'BOTH', { runsInOver: 12, wicketsInOver: 0, foursInOver: 1, sixesInOver: 1 }).pointsAwarded
    ).toBe(10);
  });
});

describe('AI fallbacks & fast moderation guardrails', () => {
  it('blocks abusive text and spam floods in stage-1 moderation', () => {
    expect(runFastModeration('What a massive six by Kohli!')).toBeNull();
    expect(runFastModeration('Check out https://a.com and https://b.com now')?.status).toBe('BLOCKED');
    expect(runFastModeration('goooooooooooooooal')?.status).toBe('BLOCKED');
  });

  it('produces crisp grounded fallback commentary and Ask Match answer', () => {
    const comm = buildFallbackCommentary({
      battingTeam: 'INDIA',
      bowlingTeam: 'AUSTRALIA',
      overLabel: '14.3',
      batterName: 'Virat Kohli',
      bowlerName: 'Pat Cummins',
      runsOffBat: 6,
      extraType: 'NONE',
      extraRuns: 0,
      totalRuns: 6,
      isFour: false,
      isSix: true,
      isWicket: false,
      wicketType: null,
      dismissedPlayerName: null,
      scoreAfter: 132,
      wicketsAfter: 2,
      target: null,
    });
    expect(comm).toContain('MASSIVE SIX');
    expect(comm).toContain('132/2');

    const sampleFacts = {
      matchHeader: 'INDIA vs AUSTRALIA',
      scoreLine: 'INDIA 132/2 in 14.3 overs',
      topBatter: 'Virat Kohli 58* (36 balls)',
      topBowler: 'Pat Cummins 1/28 (3.3 ov)',
      partnership: 'Virat Kohli & Shreyas Iyer: 48 runs',
      lastBall: 'Over 14.3: 6',
      recentHighlights: ['Over 14.3: 6'],
    };

    // 1) General cricket questions answered even with no live match data
    const emptyFacts = {
      ...sampleFacts,
      scoreLine: 'Match has not started yet',
      topBatter: 'No batting figures recorded yet',
      topBowler: 'No bowling figures recorded yet',
      partnership: '',
      lastBall: 'No deliveries bowled yet',
    };
    expect(classifyCricketQuestion('What is a no-ball?')).toBe('GENERAL_CRICKET');
    const nb = buildFallbackGroundedAnswer('What is a no-ball?', emptyFacts);
    expect(nb.category).toBe('GENERAL_CRICKET');
    expect(nb.answer.toLowerCase()).toContain('penalty run');
    expect(nb.answer.toLowerCase()).toContain('free hit');

    // 2) Live match question grounded in MongoDB facts
    expect(classifyCricketQuestion('Who is the top batter?')).toBe('LIVE_MATCH');
    const ans = buildFallbackGroundedAnswer('Who is the top batter?', sampleFacts);
    expect(ans.category).toBe('LIVE_MATCH');
    expect(ans.answer).toContain('Virat Kohli 58*');
    expect(ans.citations.length).toBeGreaterThan(0);

    // 3) Combined question (player bio + live match performance)
    expect(classifyCricketQuestion('Who is Virat?')).toBe('MATCH_AND_CRICKET');
    const combined = buildFallbackGroundedAnswer('Who is Virat?', sampleFacts);
    expect(combined.category).toBe('MATCH_AND_CRICKET');
    expect(combined.answer).toContain('Indian international batter');
    expect(combined.answer).toContain('58*');

    // 4) Out-of-scope questions politely refused
    expect(classifyCricketQuestion('What is the weather today?')).toBe('OUT_OF_SCOPE');
    const refusal = buildFallbackGroundedAnswer('What is the weather today?', sampleFacts);
    expect(refusal.category).toBe('OUT_OF_SCOPE');
    expect(refusal.answer).toBe(OUT_OF_SCOPE_REPLY);
    expect(refusal.citations).toHaveLength(0);

    // 5) Ambiguous player name asks clarification
    const ambiguous = buildFallbackGroundedAnswer("What is Rajat's role?", sampleFacts);
    expect(ambiguous.answer.toLowerCase()).toContain('which rajat');

    // 6) Missing umpire reason for no-ball is NEVER fabricated
    const noBallReason = buildFallbackGroundedAnswer('Why was the previous delivery a no-ball?', {
      ...sampleFacts,
      lastBall: 'Over 14.3: Virat Kohli vs Pat Cummins — Nb',
    });
    expect(noBallReason.answer.toLowerCase()).toContain('does not store the umpire');
  });

  it('classifies general cricket, live match, and non-cricket event queries accurately', () => {
    expect(classifyCricketQuestion('Explain LBW.')).toBe('GENERAL_CRICKET');
    expect(classifyCricketQuestion('What is a powerplay?')).toBe('GENERAL_CRICKET');
    expect(classifyCricketQuestion('Test vs ODI')).toBe('GENERAL_CRICKET');
    expect(classifyCricketQuestion('Explain the current match situation.')).toBe('LIVE_MATCH');
    expect(classifyCricketQuestion('Who won the FIFA World Cup?')).toBe('OUT_OF_SCOPE');
  });
});
