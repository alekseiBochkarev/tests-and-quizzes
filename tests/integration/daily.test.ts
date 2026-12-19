import { describe, expect, it } from "vitest";

import { answerQuestion, finishAttempt, getAttemptState } from "@/lib/attempts/service";
import {
  DAILY_BONUS_XP,
  DAILY_MIN_QUESTIONS,
  DAILY_TEST_SIZE,
  dailyDateKey,
} from "@/lib/daily/rules";
import { getDailyStatus, startDailyAttempt } from "@/lib/daily/service";
import { prisma } from "@/lib/db";
import { AttemptMode, AttemptStatus } from "@/lib/generated/prisma/enums";
import { xpForCompletion } from "@/lib/progress/stats";

import { registerIntegrationFixture } from "./helpers/fixtures";

const fixture = registerIntegrationFixture();

describe("интеграция: «Тест дня»", () => {
  it("идемпотентно стартует, а на новый день закрывает вчерашнюю попытку", async () => {
    const user = await fixture.createUser();
    await fixture.createContent(10);

    const dayOne = new Date("2026-03-15T10:00:00.000Z");
    const dayTwo = new Date("2026-03-16T10:00:00.000Z");

    const before = await getDailyStatus(user.id, dayOne);
    expect(before).toEqual({
      status: "available",
      attemptId: null,
      questionCount: null,
      correctCount: null,
      bonusXp: DAILY_BONUS_XP,
    });

    const first = await startDailyAttempt(user.id, dayOne);
    expect(first.created).toBe(true);
    expect(first.status).toBe("in_progress");
    expect(first.questionCount).toBeGreaterThanOrEqual(DAILY_MIN_QUESTIONS);
    expect(first.questionCount).toBeLessThanOrEqual(DAILY_TEST_SIZE);

    const repeated = await startDailyAttempt(user.id, dayOne);
    expect(repeated).toEqual({
      attemptId: first.attemptId,
      questionCount: first.questionCount,
      status: "in_progress",
      created: false,
    });

    const status = await getDailyStatus(user.id, dayOne);
    expect(status).toMatchObject({
      status: "in_progress",
      attemptId: first.attemptId,
      questionCount: first.questionCount,
      bonusXp: DAILY_BONUS_XP,
    });
    expect(await prisma.attempt.count({ where: { userId: user.id } })).toBe(1);

    const firstRow = await prisma.attempt.findUniqueOrThrow({ where: { id: first.attemptId } });
    expect(firstRow.mode).toBe(AttemptMode.DAILY);
    expect(firstRow.dailyDate?.toISOString().slice(0, 10)).toBe(dailyDateKey(dayOne));

    const nextDay = await startDailyAttempt(user.id, dayTwo);
    expect(nextDay.created).toBe(true);
    expect(nextDay.attemptId).not.toBe(first.attemptId);

    const stale = await prisma.attempt.findUniqueOrThrow({ where: { id: first.attemptId } });
    expect(stale.status).toBe(AttemptStatus.ABANDONED);
    expect(stale.finishedAt).not.toBeNull();

    const fresh = await prisma.attempt.findUniqueOrThrow({ where: { id: nextDay.attemptId } });
    expect(fresh.status).toBe(AttemptStatus.IN_PROGRESS);
    expect(fresh.dailyDate?.toISOString().slice(0, 10)).toBe(dailyDateKey(dayTwo));

    const repeatedNextDay = await startDailyAttempt(user.id, dayTwo);
    expect(repeatedNextDay.attemptId).toBe(nextDay.attemptId);
    expect(repeatedNextDay.created).toBe(false);
  });

  it("параллельный старт создаёт ровно одну попытку и возвращает её обоим запросам", async () => {
    const user = await fixture.createUser();
    await fixture.createContent(10);

    const day = new Date("2026-04-01T10:00:00.000Z");
    const results = await Promise.all([
      startDailyAttempt(user.id, day),
      startDailyAttempt(user.id, day),
    ]);

    expect(new Set(results.map((result) => result.attemptId)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(results.filter((result) => !result.created)).toHaveLength(1);

    const attempts = await prisma.attempt.findMany({ where: { userId: user.id } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.id).toBe(results[0]!.attemptId);
    expect(attempts[0]!.mode).toBe(AttemptMode.DAILY);
    expect(attempts[0]!.dailyDate?.toISOString().slice(0, 10)).toBe(dailyDateKey(day));
  });

  it("начисляет бонус за завершение один раз и сохраняет статус «пройден»", async () => {
    const user = await fixture.createUser();
    await fixture.createContent(10);

    const day = new Date("2026-05-01T10:00:00.000Z");
    const started = await startDailyAttempt(user.id, day);
    const state = await getAttemptState(started.attemptId, user.id);
    expect(state).not.toBeNull();
    expect(state!.questions).toHaveLength(started.questionCount);

    let answerXp = 0;
    for (const question of state!.questions) {
      expect(question.type).toBe("SINGLE_CHOICE");
      const option = question.options[0];
      if (!option) throw new Error("У вопроса нет вариантов ответа.");
      const feedback = await answerQuestion(started.attemptId, user.id, {
        questionId: question.id,
        optionId: option.id,
      });
      expect(feedback.alreadyAnswered).toBe(false);
      answerXp += feedback.xpAwarded;
    }

    const result = await finishAttempt(started.attemptId, user.id);
    const isPerfect = result.correctCount === result.questionCount;
    const expectedXp = answerXp + xpForCompletion(isPerfect) + DAILY_BONUS_XP;
    expect(result.status).toBe(AttemptStatus.COMPLETED);
    expect(result.mode).toBe(AttemptMode.DAILY);
    expect(result.answeredCount).toBe(result.questionCount);
    expect(result.xpEarned).toBe(expectedXp);

    const stats = await prisma.userStats.findUniqueOrThrow({ where: { userId: user.id } });
    expect(stats.xp).toBe(expectedXp);
    expect(stats.completedAttempts).toBe(1);
    expect(stats.totalAnswered).toBe(result.questionCount);
    expect(stats.totalCorrect).toBe(result.correctCount);

    const activity = await prisma.dailyActivity.findMany({ where: { userId: user.id } });
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({
      xp: expectedXp,
      attempts: 1,
      answered: result.questionCount,
      correct: result.correctCount,
    });

    const status = await getDailyStatus(user.id, day);
    expect(status).toMatchObject({
      status: "completed",
      attemptId: started.attemptId,
      questionCount: result.questionCount,
      correctCount: result.correctCount,
      bonusXp: DAILY_BONUS_XP,
    });

    const repeatedStart = await startDailyAttempt(user.id, day);
    expect(repeatedStart).toMatchObject({
      attemptId: started.attemptId,
      status: "completed",
      created: false,
    });

    const repeatedFinish = await finishAttempt(started.attemptId, user.id);
    expect(repeatedFinish.xpEarned).toBe(expectedXp);
    const statsAfterRepeated = await prisma.userStats.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(statsAfterRepeated.xp).toBe(expectedXp);
    expect(statsAfterRepeated.completedAttempts).toBe(1);
    const activityAfterRepeated = await prisma.dailyActivity.findMany({
      where: { userId: user.id },
    });
    expect(activityAfterRepeated).toHaveLength(1);
    expect(activityAfterRepeated[0]!.xp).toBe(expectedXp);
  });
});
