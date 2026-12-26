import { XP_AWARDS, LEVELS, BADGES, calculateLevel } from './gamificationConstants';
import {
  XP_AWARDS as BACKEND_XP_AWARDS,
  LEVELS as BACKEND_LEVELS,
  BADGES as BACKEND_BADGES,
} from '../../../backend/utils/gamificationConstants';

describe('frontend and backend gamification constants stay in sync', () => {
  it('uses the same awards and every level threshold and title', () => {
    expect(XP_AWARDS).toEqual(BACKEND_XP_AWARDS);
    expect(LEVELS).toEqual(BACKEND_LEVELS);
  });

  it('uses the same badge IDs and displayed metadata', () => {
    // The backend alone stores the rule used to award each badge.
    const publicBackendBadges = BACKEND_BADGES.map(({ id, name, description, icon }) => ({
      id, name, description, icon,
    }));
    expect(BADGES).toEqual(publicBackendBadges);
  });

  it('has no duplicate badge IDs in either catalog', () => {
    for (const badges of [BADGES, BACKEND_BADGES]) {
      expect(new Set(badges.map(({ id }) => id)).size).toBe(badges.length);
    }
  });
});

describe('XP_AWARDS', () => {
  it('TRANSACTION award is 10 XP', () => {
    expect(XP_AWARDS.TRANSACTION).toBe(10);
  });

  it('BUDGET_MET award is 50 XP', () => {
    expect(XP_AWARDS.BUDGET_MET).toBe(50);
  });

  it('STREAK_BONUS_MULTIPLIER is 5', () => {
    expect(XP_AWARDS.STREAK_BONUS_MULTIPLIER).toBe(5);
  });

  it('all XP values are positive integers', () => {
    for (const value of Object.values(XP_AWARDS)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });
});

describe('LEVELS', () => {
  it('has exactly 7 levels', () => {
    expect(LEVELS).toHaveLength(7);
  });

  it('first level starts at 0 XP', () => {
    expect(LEVELS[0].requiredXP).toBe(0);
    expect(LEVELS[0].level).toBe(1);
  });

  it('max level is 7', () => {
    expect(LEVELS[LEVELS.length - 1].level).toBe(7);
  });

  it('levels are in ascending XP order', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      expect(LEVELS[i].requiredXP).toBeGreaterThan(LEVELS[i - 1].requiredXP);
    }
  });

  it('each level has level, requiredXP, and title', () => {
    for (const level of LEVELS) {
      expect(level).toHaveProperty('level');
      expect(level).toHaveProperty('requiredXP');
      expect(level).toHaveProperty('title');
    }
  });
});

describe('BADGES', () => {
  it('is a non-empty array', () => {
    expect(Array.isArray(BADGES)).toBe(true);
    expect(BADGES.length).toBeGreaterThan(0);
  });

  it('each badge has id, name, description, and icon', () => {
    for (const badge of BADGES) {
      expect(badge).toHaveProperty('id');
      expect(badge).toHaveProperty('name');
      expect(badge).toHaveProperty('description');
      expect(badge).toHaveProperty('icon');
    }
  });

  it('has FIRST_TRANSACTION badge', () => {
    expect(BADGES.some((b) => b.id === 'FIRST_TRANSACTION')).toBe(true);
  });

  it('has display metadata and stable uppercase IDs for every badge', () => {
    for (const { id, name, description, icon } of BADGES) {
      expect(id).toMatch(/^[A-Z][A-Z0-9_]*$/);
      for (const text of [name, description, icon]) {
        expect(typeof text).toBe('string');
        expect(text.trim()).not.toBe('');
      }
    }
  });

  it('sets the XP_500 badge rule at 500 XP while the user is still level 3', () => {
    const badge = BACKEND_BADGES.find(({ id }) => id === 'XP_500');
    expect(badge.condition).toEqual({ type: 'XP_MILESTONE', value: 500 });
    expect(calculateLevel(badge.condition.value).level).toBe(3);
  });
});

describe('calculateLevel', () => {
  it('returns level 1 for 0 XP', () => {
    expect(calculateLevel(0).level).toBe(1);
  });

  it('returns level 2 for 100 XP', () => {
    expect(calculateLevel(100).level).toBe(2);
  });

  it('returns level 7 for max XP (2500+)', () => {
    expect(calculateLevel(3000).level).toBe(7);
  });

  it('returns progress 100 at max level', () => {
    expect(calculateLevel(3000).progress).toBe(100);
  });

  it('returns correct title for level 1', () => {
    expect(calculateLevel(0).title).toBe('Budget Beginner');
  });

  it('returns correct title for level 5', () => {
    expect(calculateLevel(1000).title).toBe('Wealth Wizard');
  });

  it('returns correct nextLevelXP for level 1', () => {
    expect(calculateLevel(0).nextLevelXP).toBe(100);
  });

  it.each(BACKEND_LEVELS.slice(1))(
    'reaches level $level at $requiredXP XP, but not one XP earlier',
    ({ level, requiredXP, title }) => {
      expect(calculateLevel(requiredXP - 1).level).toBe(level - 1);
      expect(calculateLevel(requiredXP)).toMatchObject({ level, title });
    }
  );

  it.each([
    [50, 0, 500, 3],
    [60, 0, 600, 4],
    [60, 6, 900, 4],
    [60, 8, 1000, 5],
  ])(
    '%i transactions and %i budget goals yield %i XP at level %i',
    (transactions, goals, totalXP, level) => {
      const earnedXP = transactions * XP_AWARDS.TRANSACTION + goals * XP_AWARDS.BUDGET_MET;
      expect(earnedXP).toBe(totalXP);
      expect(calculateLevel(earnedXP).level).toBe(level);
    }
  );
});
