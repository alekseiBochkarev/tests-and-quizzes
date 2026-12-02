import { describe, expect, it } from "vitest";

import {
  guestLimitReached,
  isBetterProgress,
  summarizeActivity,
  type ActivitySnapshot,
  type ProgressSnapshot,
} from "@/lib/guest/rules";

function progress(overrides: Partial<ProgressSnapshot> = {}): ProgressSnapshot {
  return {
    masteryLevel: 0,
    lastSeenAt: null,
    seenCount: 0,
    ...overrides,
  };
}

function activity(date: string, overrides: Partial<ActivitySnapshot> = {}): ActivitySnapshot {
  return {
    date: new Date(date),
    xp: 0,
    attempts: 0,
    answered: 0,
    correct: 0,
    ...overrides,
  };
}

describe("isBetterProgress", () => {
  it("выбирает более высокое освоение", () => {
    expect(isBetterProgress(progress({ masteryLevel: 4 }), progress({ masteryLevel: 2 }))).toBe(
      true,
    );
    expect(isBetterProgress(progress({ masteryLevel: 2 }), progress({ masteryLevel: 4 }))).toBe(
      false,
    );
  });

  it("при равном освоении выбирает более поздний ответ", () => {
    const older = progress({ masteryLevel: 3, lastSeenAt: new Date("2026-11-01T10:00:00Z") });
    const newer = progress({ masteryLevel: 3, lastSeenAt: new Date("2026-12-01T10:00:00Z") });

    expect(isBetterProgress(newer, older)).toBe(true);
    expect(isBetterProgress(older, newer)).toBe(false);
  });

  it("при равном освоении и времени выбирает больше показов", () => {
    const seen = new Date("2026-12-01T10:00:00Z");
    expect(
      isBetterProgress(
        progress({ masteryLevel: 2, lastSeenAt: seen, seenCount: 5 }),
        progress({ masteryLevel: 2, lastSeenAt: seen, seenCount: 3 }),
      ),
    ).toBe(true);
  });

  it("не считает текущую запись лучше самой себя", () => {
    const row = progress({
      masteryLevel: 3,
      lastSeenAt: new Date("2026-12-01T10:00:00Z"),
      seenCount: 4,
    });
    expect(isBetterProgress(row, row)).toBe(false);
  });
});

describe("summarizeActivity", () => {
  it("складывает баллы и ответы по дням", () => {
    const totals = summarizeActivity([
      activity("2026-11-30T00:00:00Z", { xp: 10, attempts: 1, answered: 5, correct: 3 }),
      activity("2026-12-01T00:00:00Z", { xp: 7, attempts: 1, answered: 2, correct: 2 }),
      activity("2026-12-01T00:00:00Z", { xp: 3, answered: 1, correct: 0 }),
    ]);

    expect(totals.xp).toBe(20);
    expect(totals.attempts).toBe(2);
    expect(totals.answered).toBe(8);
    expect(totals.correct).toBe(5);
  });

  it("считает серию подряд и лучшую серию", () => {
    const totals = summarizeActivity([
      activity("2026-11-28T00:00:00Z", { attempts: 1 }),
      activity("2026-11-30T00:00:00Z", { attempts: 1 }),
      activity("2026-12-01T00:00:00Z", { attempts: 1 }),
      activity("2026-12-02T00:00:00Z", { attempts: 1 }),
    ]);

    expect(totals.dailyStreak).toBe(3);
    expect(totals.longestStreak).toBe(3);
    expect(totals.lastActiveDate?.toISOString()).toBe("2026-12-02T00:00:00.000Z");
  });

  it("берёт лучшую серию, даже если текущая короче", () => {
    const totals = summarizeActivity([
      activity("2026-11-01T00:00:00Z", { attempts: 1 }),
      activity("2026-11-02T00:00:00Z", { attempts: 1 }),
      activity("2026-11-03T00:00:00Z", { attempts: 1 }),
      activity("2026-11-10T00:00:00Z", { attempts: 1 }),
    ]);

    expect(totals.dailyStreak).toBe(1);
    expect(totals.longestStreak).toBe(3);
  });

  it("день с ответами прерванной тренировки серию не продлевает", () => {
    const totals = summarizeActivity([
      activity("2026-11-30T00:00:00Z", { attempts: 1 }),
      activity("2026-12-01T00:00:00Z", { answered: 3, correct: 2 }),
      activity("2026-12-02T00:00:00Z", { attempts: 1 }),
    ]);

    // Баллы и ответы учитываются, но серия — только по завершённым тестам.
    expect(totals.answered).toBe(3);
    expect(totals.dailyStreak).toBe(1);
    expect(totals.longestStreak).toBe(1);
    expect(totals.lastActiveDate?.toISOString()).toBe("2026-12-02T00:00:00.000Z");
  });

  it("без активности возвращает нули", () => {
    const totals = summarizeActivity([]);
    expect(totals).toMatchObject({
      xp: 0,
      attempts: 0,
      answered: 0,
      correct: 0,
      dailyStreak: 0,
      longestStreak: 0,
      lastActiveDate: null,
    });
  });
});

describe("guestLimitReached", () => {
  it("срабатывает при достижении лимита", () => {
    expect(guestLimitReached(2, 3)).toBe(false);
    expect(guestLimitReached(3, 3)).toBe(true);
    expect(guestLimitReached(4, 3)).toBe(true);
  });

  it("нулевой лимит означает «без ограничения»", () => {
    expect(guestLimitReached(100, 0)).toBe(false);
  });
});
