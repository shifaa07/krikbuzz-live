import 'dotenv/config';
import { closeDatabase, connectDatabase } from '../config/db.js';
import {
  BallModel,
  ChatMessageModel,
  InningsModel,
  MatchModel,
  PlayerModel,
  PredictionModel,
  TeamModel,
  UserModel,
} from '../models/index.js';

const INDIA_ROSTER: Array<{
  fullName: string;
  shortName: string;
  role: 'BAT' | 'BOWL' | 'ALL' | 'WK';
  bowlingStyle: string | null;
}> = [
  { fullName: 'Rohit Sharma', shortName: 'R. Sharma', role: 'BAT', bowlingStyle: null },
  { fullName: 'Shubman Gill', shortName: 'S. Gill', role: 'BAT', bowlingStyle: null },
  { fullName: 'Virat Kohli', shortName: 'V. Kohli', role: 'BAT', bowlingStyle: null },
  { fullName: 'Shreyas Iyer', shortName: 'S. Iyer', role: 'BAT', bowlingStyle: null },
  { fullName: 'KL Rahul', shortName: 'KL Rahul', role: 'WK', bowlingStyle: null },
  { fullName: 'Hardik Pandya', shortName: 'H. Pandya', role: 'ALL', bowlingStyle: 'Right-arm fast-medium' },
  { fullName: 'Ravindra Jadeja', shortName: 'R. Jadeja', role: 'ALL', bowlingStyle: 'Left-arm orthodox' },
  { fullName: 'Axar Patel', shortName: 'A. Patel', role: 'ALL', bowlingStyle: 'Left-arm orthodox' },
  { fullName: 'Kuldeep Yadav', shortName: 'K. Yadav', role: 'BOWL', bowlingStyle: 'Left-arm wrist-spin' },
  { fullName: 'Jasprit Bumrah', shortName: 'J. Bumrah', role: 'BOWL', bowlingStyle: 'Right-arm fast' },
  { fullName: 'Mohammed Shami', shortName: 'M. Shami', role: 'BOWL', bowlingStyle: 'Right-arm fast-medium' },
];

const AUSTRALIA_ROSTER: Array<{
  fullName: string;
  shortName: string;
  role: 'BAT' | 'BOWL' | 'ALL' | 'WK';
  bowlingStyle: string | null;
}> = [
  { fullName: 'Travis Head', shortName: 'T. Head', role: 'BAT', bowlingStyle: null },
  { fullName: 'Mitchell Marsh', shortName: 'M. Marsh', role: 'ALL', bowlingStyle: 'Right-arm medium' },
  { fullName: 'Steve Smith', shortName: 'S. Smith', role: 'BAT', bowlingStyle: null },
  { fullName: 'Marnus Labuschagne', shortName: 'M. Labuschagne', role: 'BAT', bowlingStyle: null },
  { fullName: 'Josh Inglis', shortName: 'J. Inglis', role: 'WK', bowlingStyle: null },
  { fullName: 'Glenn Maxwell', shortName: 'G. Maxwell', role: 'ALL', bowlingStyle: 'Right-arm off-break' },
  { fullName: 'Marcus Stoinis', shortName: 'M. Stoinis', role: 'ALL', bowlingStyle: 'Right-arm medium' },
  { fullName: 'Pat Cummins', shortName: 'P. Cummins', role: 'BOWL', bowlingStyle: 'Right-arm fast' },
  { fullName: 'Mitchell Starc', shortName: 'M. Starc', role: 'BOWL', bowlingStyle: 'Left-arm fast' },
  { fullName: 'Adam Zampa', shortName: 'A. Zampa', role: 'BOWL', bowlingStyle: 'Right-arm leg-break' },
  { fullName: 'Josh Hazlewood', shortName: 'J. Hazlewood', role: 'BOWL', bowlingStyle: 'Right-arm fast-medium' },
];

async function main() {
  console.log('Seeding Krikbuzz Live MongoDB database (idempotent, no fake users/predictions/chat/balls)...');
  await connectDatabase();

  // Ensure compound unique indexes are synced before seeding
  await Promise.all([
    UserModel.syncIndexes(),
    TeamModel.syncIndexes(),
    PlayerModel.syncIndexes(),
    MatchModel.syncIndexes(),
    InningsModel.syncIndexes(),
    BallModel.syncIndexes(),
    PredictionModel.syncIndexes(),
    ChatMessageModel.syncIndexes(),
  ]);

  let teamsInserted = 0;
  let teamsUpdated = 0;
  let playersInserted = 0;
  let playersUpdated = 0;
  let matchesInserted = 0;
  let matchesUpdated = 0;
  let inningsInserted = 0;
  let inningsUpdated = 0;

  const upsertTeam = async (payload: {
    code: string;
    name: string;
    shortName: string;
    flagCode: string;
    primaryHex: string;
    secondaryHex: string;
    accentHex: string;
  }) => {
    const existing = await TeamModel.findOne({ code: payload.code }).lean();
    if (!existing) {
      const created = await TeamModel.create(payload);
      teamsInserted += 1;
      return created;
    }
    const updated = await TeamModel.findByIdAndUpdate(
      existing._id,
      { $set: payload },
      { new: true }
    );
    teamsUpdated += 1;
    return updated!;
  };

  const india = await upsertTeam({
    code: 'IND',
    name: 'INDIA',
    shortName: 'IND',
    flagCode: 'IN',
    primaryHex: '#0E4AA8',
    secondaryHex: '#071E4A',
    accentHex: '#38BDF8',
  });

  const australia = await upsertTeam({
    code: 'AUS',
    name: 'AUSTRALIA',
    shortName: 'AUS',
    flagCode: 'AU',
    primaryHex: '#236B14',
    secondaryHex: '#0D2B08',
    accentHex: '#84CC16',
  });

  const upsertRoster = async (
    teamId: string,
    roster: typeof INDIA_ROSTER
  ) => {
    const docs = [];
    for (let i = 0; i < roster.length; i++) {
      const p = roster[i];
      const existing = await PlayerModel.findOne({ teamId, fullName: p.fullName }).lean();
      if (!existing) {
        const created = await PlayerModel.create({
          teamId,
          fullName: p.fullName,
          shortName: p.shortName,
          role: p.role,
          battingOrder: i + 1,
          bowlingStyle: p.bowlingStyle,
        });
        playersInserted += 1;
        docs.push(created);
      } else {
        const updated = await PlayerModel.findByIdAndUpdate(
          existing._id,
          {
            $set: {
              shortName: p.shortName,
              role: p.role,
              battingOrder: i + 1,
              bowlingStyle: p.bowlingStyle,
            },
          },
          { new: true }
        );
        playersUpdated += 1;
        docs.push(updated!);
      }
    }
    return docs;
  };

  const indiaPlayers = await upsertRoster(india._id, INDIA_ROSTER);
  const ausPlayers = await upsertRoster(australia._id, AUSTRALIA_ROSTER);

  const demoMatchId = process.env.DEMO_MATCH_ID || 'demo';
  const existingMatch = await MatchModel.findById(demoMatchId).lean();

  if (!existingMatch) {
    await MatchModel.create({
      _id: demoMatchId,
      slug: 'india-vs-australia-demo',
      seriesName: 'CHAMPIONS TROPHY 2025',
      format: 'T20',
      oversLimit: 20,
      venue: 'M. CHINNASWAMY STADIUM, BENGALURU',
      scheduledAt: new Date(),
      status: 'LIVE',
      cycleNumber: 1,
      teamAId: india._id,
      teamBId: australia._id,
      tossWinnerTeamId: india._id,
      tossDecision: 'BAT',
      currentInningsNumber: 1,
      lastSeq: 0,
      simEnabled: true,
      simIntervalMs: Number(process.env.SIM_INTERVAL_MS || 3000),
    });
    matchesInserted += 1;
  } else {
    matchesUpdated += 0; // Leave live demo match state untouched on re-seed
  }

  const existingInnings = await InningsModel.findOne({
    matchId: demoMatchId,
    cycleNumber: 1,
    inningsNumber: 1,
  }).lean();

  if (!existingInnings && !existingMatch) {
    await InningsModel.create({
      matchId: demoMatchId,
      cycleNumber: 1,
      inningsNumber: 1,
      battingTeamId: india._id,
      bowlingTeamId: australia._id,
      strikerId: indiaPlayers[0]._id,
      nonStrikerId: indiaPlayers[1]._id,
      currentBowlerId: ausPlayers[8]._id, // Mitchell Starc opens
    });
    inningsInserted += 1;
  } else if (existingInnings) {
    inningsUpdated += 0; // Leave live innings untouched on re-seed
  }

  console.log(
    JSON.stringify(
      {
        matchId: demoMatchId,
        teams: { inserted: teamsInserted, updated: teamsUpdated },
        players: { inserted: playersInserted, updated: playersUpdated },
        matches: { inserted: matchesInserted, updated: matchesUpdated },
        innings: { inserted: inningsInserted, updated: inningsUpdated },
      },
      null,
      2
    )
  );
  console.log('MongoDB seed completed cleanly.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await closeDatabase();
  });
