import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(120).toLowerCase(),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(24, 'Username must be at most 24 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may contain only letters, numbers, and underscores'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(120).toLowerCase(),
  password: z.string().min(1, 'Password is required').max(72),
});

export const predictionKindSchema = z.enum([
  'OVER_RUNS_BUCKET',
  'WICKET_IN_OVER',
  'BOUNDARY_IN_OVER',
]);

export const validChoicesByKind: Record<z.infer<typeof predictionKindSchema>, string[]> = {
  OVER_RUNS_BUCKET: ['0-5', '6-10', '11+'],
  WICKET_IN_OVER: ['YES', 'NO'],
  BOUNDARY_IN_OVER: ['NONE', 'FOUR_ONLY', 'SIX_ONLY', 'BOTH'],
};

export const createPredictionSchema = z
  .object({
    inningsNumber: z.number().int().min(1).max(2),
    targetOverNumber: z.number().int().min(0).max(19),
    kind: predictionKindSchema.default('OVER_RUNS_BUCKET'),
    choice: z.string().trim().min(1).max(20),
  })
  .superRefine((val, ctx) => {
    const allowed = validChoicesByKind[val.kind];
    if (!allowed.includes(val.choice)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid choice "${val.choice}" for ${val.kind}`,
        path: ['choice'],
      });
    }
  });

export const chatMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(280, 'Message must be at most 280 characters'),
  clientMsgId: z.string().trim().min(1).max(64).optional(),
});

export const askMatchSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, 'Ask a question of at least 3 characters')
    .max(300, 'Question must be at most 300 characters'),
});

export const adminSimulateSchema = z.object({
  action: z.enum(['STEP', 'BURST', 'START', 'PAUSE', 'RESET', 'SET_INTERVAL']),
  count: z.number().int().min(1).max(24).optional(),
  intervalMs: z.number().int().min(1000).max(30000).optional(),
});

export const adminModerationSchema = z.object({
  action: z.enum(['APPROVE', 'DELETE', 'MUTE_USER']),
  muteMinutes: z.number().int().min(1).max(1440).optional(),
});

export const matchJoinSchema = z.object({
  matchId: z.string().trim().min(1).max(64),
  lastCycleNumber: z.number().int().min(1).optional(),
  lastSeq: z.number().int().min(0).optional(),
});

export const matchReplaySchema = z.object({
  matchId: z.string().trim().min(1).max(64),
  cycleNumber: z.number().int().min(1),
  fromSeq: z.number().int().min(0),
});

export const chatSendSocketSchema = z.object({
  matchId: z.string().trim().min(1).max(64),
  clientMsgId: z.string().trim().min(1).max(64),
  body: z.string().trim().min(1).max(280),
});

