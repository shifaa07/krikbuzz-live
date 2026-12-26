import { describe, expect, it } from 'vitest';
import { sanitizeChatText } from '../src/modules/chat/chat.service.js';
import { generateSimulatedDelivery } from '../src/modules/cricket/ball-generator.js';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('sanitizeChatText', () => {
  it('strips control characters, collapses whitespace, and trims edges', () => {
    expect(sanitizeChatText('  What\u0000 a\t\tshot!\u0007\n\n  ')).toBe('What a shot!');
  });

  it('returns an empty string when input contains only whitespace or control chars', () => {
    expect(sanitizeChatText('\u0001\u001F   \t  ')).toBe('');
  });

  it('preserves standard cricket text, punctuation, and emojis', () => {
    expect(sanitizeChatText('6 runs! What a cover drive by Kohli 🔥')).toBe(
      '6 runs! What a cover drive by Kohli 🔥'
    );
  });
});

describe('generateSimulatedDelivery', () => {
  it('produces reproducible outcomes for the same seeded RNG', () => {
    const a = generateSimulatedDelivery({
      overNumber: 3,
      oversLimit: 20,
      wickets: 1,
      freeHit: false,
      requiredRunRate: null,
      rng: createSeededRng(42),
    });
    const b = generateSimulatedDelivery({
      overNumber: 3,
      oversLimit: 20,
      wickets: 1,
      freeHit: false,
      requiredRunRate: null,
      rng: createSeededRng(42),
    });
    expect(a).toEqual(b);
  });

  it('selects dot ball at rng=0 and bye/leg-bye at rng=0.999', () => {
    const dot = generateSimulatedDelivery({
      overNumber: 2,
      oversLimit: 20,
      wickets: 0,
      freeHit: false,
      requiredRunRate: null,
      rng: () => 0,
    });
    expect(dot).toMatchObject({ runsOffBat: 0, extraType: 'NONE', extraRuns: 0, isWicket: false });

    const bye = generateSimulatedDelivery({
      overNumber: 10,
      oversLimit: 20,
      wickets: 2,
      freeHit: false,
      requiredRunRate: null,
      rng: () => 0.999,
    });
    expect(['BYE', 'LEG_BYE']).toContain(bye.extraType);
    expect(bye.isWicket).toBe(false);
  });

  it('produces higher boundary frequency in death overs than middle overs and enforces free-hit safety', () => {
    const midRng = createSeededRng(2025);
    const deathRng = createSeededRng(2025);

    let midBoundaries = 0;
    let deathBoundaries = 0;

    for (let i = 0; i < 400; i++) {
      const mid = generateSimulatedDelivery({
        overNumber: 10, // 50% -> middle overs
        oversLimit: 20,
        wickets: 3,
        freeHit: false,
        requiredRunRate: null,
        rng: midRng,
      });
      if (mid.runsOffBat === 4 || mid.runsOffBat === 6) midBoundaries += 1;

      const death = generateSimulatedDelivery({
        overNumber: 18, // 90% -> death overs
        oversLimit: 20,
        wickets: 4,
        freeHit: true,
        requiredRunRate: 12,
        rng: deathRng,
      });
      if (death.runsOffBat === 4 || death.runsOffBat === 6) deathBoundaries += 1;
      if (death.isWicket) {
        expect(death.wicketType).toBe('RUN_OUT');
      }
    }

    expect(deathBoundaries).toBeGreaterThan(midBoundaries);
  });
});

