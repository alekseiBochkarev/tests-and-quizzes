import { describe, expect, it } from "vitest";

import { startDailyAttempt } from "@/lib/daily/service";
import { prisma } from "@/lib/db";
import { AttemptStatus } from "@/lib/generated/prisma/enums";
import { mergeGuestProgress } from "@/lib/guest/merge";
import { levelForXp } from "@/lib/progress/level";

import { completeFixtureTraining } from "./helpers/attempts";
import { registerIntegrationFixture } from "./helpers/fixtures";

const fixture = registerIntegrationFixture();

describe("интеграция: перенос прогресса гостя", () => {
  it("переносит попытки и прогресс, разрешает конфликт «Теста дня» и пересчитывает статистику", async () => {
    const account = await fixture.createUser();
    const guest = await fixture.createUser({ isGuest: true });
    const content = await fixture.createContent(10);
    const topic = content.topics[0]!;

    const accountResult = await completeFixtureTraining(account.id, content, 10);
    const guestResult = await completeFixtureTraining(guest.id, content, 1);

    const dailyNow = new Date("2026-03-15T10:00:00.000Z");
    const accountDaily = await startDailyAttempt(account.id, dailyNow);
    const guestDaily = await startDailyAttempt(guest.id, dailyNow);
    expect(accountDaily.created).toBe(true);
    expect(guestDaily.created).toBe(true);
    expect(accountDaily.attemptId).not.toBe(guestDaily.attemptId);

    const merged = await mergeGuestProgress(guest.id, account.id);
    expect(merged).toEqual({ merged: true, movedAttempts: 2 });

    // Гость удалён после переноса.
    expect(await prisma.user.findUnique({ where: { id: guest.id } })).toBeNull();

    // Обе гостевые попытки перешли аккаунту; конфликтную «Тест дня» оставили в истории без даты.
    const guestTrainingAfter = await prisma.attempt.findUniqueOrThrow({
      where: { id: guestResult.id },
    });
    expect(guestTrainingAfter.userId).toBe(account.id);
    expect(guestTrainingAfter.status).toBe(AttemptStatus.COMPLETED);
    expect(guestTrainingAfter.dailyDate).toBeNull();

    const guestDailyAfter = await prisma.attempt.findUniqueOrThrow({
      where: { id: guestDaily.attemptId },
    });
    expect(guestDailyAfter.userId).toBe(account.id);
    expect(guestDailyAfter.status).toBe(AttemptStatus.IN_PROGRESS);
    expect(guestDailyAfter.dailyDate).toBeNull();

    const accountDailyAfter = await prisma.attempt.findUniqueOrThrow({
      where: { id: accountDaily.attemptId },
    });
    expect(accountDailyAfter.userId).toBe(account.id);
    expect(accountDailyAfter.dailyDate?.toISOString().slice(0, 10)).toBe("2026-03-15");

    // У аккаунта остались своя тренировка, своя «Тест дня» и две перенесённые попытки.
    expect(await prisma.attempt.count({ where: { userId: account.id } })).toBe(4);

    // При конфликте прогресса по вопросу побеждает более высокое освоение аккаунта.
    const progressRows = await prisma.questionProgress.findMany({
      where: { userId: account.id, question: { topicId: topic.id } },
    });
    expect(progressRows).toHaveLength(10);
    for (const row of progressRows) {
      expect(row.seenCount).toBe(1);
      expect(row.correctCount).toBe(1);
      expect(row.wrongCount).toBe(0);
      expect(row.masteryLevel).toBe(2);
    }
    expect(await prisma.questionProgress.count({ where: { userId: guest.id } })).toBe(0);

    // Агрегат темы пересобран из итоговых вопросов, а не скопирован у гостя.
    const topicProgress = await prisma.topicProgress.findUniqueOrThrow({
      where: { userId_topicId: { userId: account.id, topicId: topic.id } },
    });
    expect(topicProgress).toMatchObject({
      totalQuestions: 10,
      seenQuestions: 10,
      masteredQuestions: 0,
      answeredCount: 10,
      correctCount: 10,
      masteryPoints: 20,
    });
    expect(topicProgress.progress).toBeCloseTo(40);
    expect(topicProgress.accuracy).toBeCloseTo(100);

    // Статистика пересчитана из перенесённых попыток и активности по дням.
    const expectedXp = accountResult.xpEarned + guestResult.xpEarned;
    const stats = await prisma.userStats.findUniqueOrThrow({ where: { userId: account.id } });
    expect(stats.xp).toBe(expectedXp);
    expect(stats.level).toBe(levelForXp(expectedXp));
    expect(stats.totalAttempts).toBe(4);
    expect(stats.completedAttempts).toBe(2);
    expect(stats.totalAnswered).toBe(20);
    expect(stats.totalCorrect).toBe(11);
    expect(stats.bestAccuracy).toBe(100);
    expect(stats.dailyStreak).toBeGreaterThanOrEqual(1);
    expect(stats.longestStreak).toBeGreaterThanOrEqual(1);
    expect(stats.lastActiveDate).not.toBeNull();

    const activity = await prisma.dailyActivity.findMany({ where: { userId: account.id } });
    expect(activity.reduce((sum, row) => sum + row.xp, 0)).toBe(expectedXp);
    expect(activity.reduce((sum, row) => sum + row.attempts, 0)).toBe(2);
    expect(activity.reduce((sum, row) => sum + row.answered, 0)).toBe(20);
    expect(activity.reduce((sum, row) => sum + row.correct, 0)).toBe(11);

    // Наблюдения по темам пересчитаны по перенесённой истории.
    const affinity = await prisma.topicAffinity.findUnique({
      where: { userId_topicId: { userId: account.id, topicId: topic.id } },
    });
    expect(affinity).not.toBeNull();
    expect(affinity!.signalCount).toBeGreaterThan(0);

    // Повторный merge идемпотентен: гость уже удалён, данные не меняются.
    const secondMerge = await mergeGuestProgress(guest.id, account.id);
    expect(secondMerge).toEqual({ merged: false, movedAttempts: 0 });
    const statsAfterSecondMerge = await prisma.userStats.findUniqueOrThrow({
      where: { userId: account.id },
    });
    expect(statsAfterSecondMerge.xp).toBe(stats.xp);
    expect(statsAfterSecondMerge.totalAttempts).toBe(4);
    expect(statsAfterSecondMerge.totalAnswered).toBe(20);
    expect(await prisma.attempt.count({ where: { userId: account.id } })).toBe(4);
  });

  it("параллельный merge переносит данные ровно один раз", async () => {
    const account = await fixture.createUser();
    const guest = await fixture.createUser({ isGuest: true });
    const content = await fixture.createContent(10);
    const guestResult = await completeFixtureTraining(guest.id, content, 10);

    const results = await Promise.all([
      mergeGuestProgress(guest.id, account.id),
      mergeGuestProgress(guest.id, account.id),
    ]);

    const merged = results.filter((result) => result.merged);
    const skipped = results.filter((result) => !result.merged);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.movedAttempts).toBe(1);
    expect(skipped).toEqual([{ merged: false, movedAttempts: 0 }]);

    expect(await prisma.user.findUnique({ where: { id: guest.id } })).toBeNull();
    const attempts = await prisma.attempt.findMany({ where: { userId: account.id } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.id).toBe(guestResult.id);
    expect(attempts[0]!.status).toBe(AttemptStatus.COMPLETED);

    const stats = await prisma.userStats.findUniqueOrThrow({ where: { userId: account.id } });
    expect(stats.xp).toBe(guestResult.xpEarned);
    expect(stats.totalAttempts).toBe(1);
    expect(stats.completedAttempts).toBe(1);
    expect(stats.totalAnswered).toBe(10);
    expect(stats.totalCorrect).toBe(10);

    const progressRows = await prisma.questionProgress.findMany({
      where: { userId: account.id },
    });
    expect(progressRows).toHaveLength(10);
  });
});
