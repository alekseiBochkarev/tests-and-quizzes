import { recalculateTopics } from "@/lib/attempts/service";
import { prisma } from "@/lib/db";
import { AttemptStatus } from "@/lib/generated/prisma/enums";
import type { Prisma } from "@/lib/generated/prisma/client";
import { levelForXp } from "@/lib/progress/level";
import { mergeReviewStage } from "@/lib/progress/mastery";
import { isBetterProgress, summarizeActivity } from "@/lib/guest/rules";

/**
 * Перенос прогресса гостя на аккаунт (GST-02).
 *
 * Merge выполняется одной транзакцией: либо переносится всё, либо откатывается
 * всё. Первым шагом гость «забирается» условным UPDATE (`isGuest=true`).
 * Параллельный merge блокируется на строке и после коммита первого получает
 * `count=0`, поэтому повторный вызов ничего не делает.
 *
 * Конфликты:
 * - «Тест дня» за ту же дату у аккаунта уже есть → у гостевой попытки
 *   обнуляется `dailyDate`, попытка остаётся обычной записью в истории;
 * - прогресс по вопросу — побеждает более высокое освоение, затем более
 *   поздний `lastSeenAt`, затем больше показов; у освоенного вопроса ступень
 *   повторения берётся максимальной из двух записей;
 * - `TopicProgress` не переносится, а пересчитывается по итоговым вопросам;
 * - `UserStats` и серия пересчитываются из перенесённых попыток и активности.
 */

export type MergeGuestResult = {
  merged: boolean;
  movedAttempts: number;
};

const NO_MERGE: MergeGuestResult = { merged: false, movedAttempts: 0 };

async function recomputeUserStats(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  const [
    totalAttempts,
    completedAttempts,
    totalAnswered,
    totalCorrect,
    activity,
    accuracyRows,
    user,
  ] = await Promise.all([
    tx.attempt.count({ where: { userId } }),
    tx.attempt.count({ where: { userId, status: AttemptStatus.COMPLETED } }),
    tx.attemptAnswer.count({ where: { answeredAt: { not: null }, attempt: { userId } } }),
    tx.attemptAnswer.count({ where: { isCorrect: true, attempt: { userId } } }),
    tx.dailyActivity.findMany({
      where: { userId },
      select: { date: true, xp: true, attempts: true, answered: true, correct: true },
    }),
    tx.attempt.findMany({
      where: { userId, status: AttemptStatus.COMPLETED, questionCount: { gte: 10 } },
      select: { correctCount: true, questionCount: true },
    }),
    tx.user.findUnique({ where: { id: userId }, select: { timezone: true } }),
  ]);

  const totals = summarizeActivity(activity);
  const bestAccuracy = accuracyRows.reduce((best, row) => {
    if (row.questionCount <= 0) return best;
    return Math.max(best, (row.correctCount / row.questionCount) * 100);
  }, 0);
  const timezone = user?.timezone ?? "Europe/Moscow";

  const data = {
    xp: totals.xp,
    level: levelForXp(totals.xp),
    totalAttempts,
    completedAttempts,
    totalAnswered,
    totalCorrect,
    bestAccuracy,
    dailyStreak: totals.dailyStreak,
    longestStreak: totals.longestStreak,
    lastActiveDate: totals.lastActiveDate,
    timezone,
  };

  await tx.userStats.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
}

async function mergeQuestionProgress(
  tx: Prisma.TransactionClient,
  guestId: string,
  userId: string,
): Promise<string[]> {
  const guestRows = await tx.questionProgress.findMany({
    where: { userId: guestId },
    include: { question: { select: { topicId: true } } },
  });

  const topicIds = new Set<string>();

  for (const guestRow of guestRows) {
    topicIds.add(guestRow.question.topicId);

    const target = await tx.questionProgress.findUnique({
      where: { userId_questionId: { userId, questionId: guestRow.questionId } },
    });

    if (!target) {
      await tx.questionProgress.update({
        where: { id: guestRow.id },
        data: { userId },
      });
      continue;
    }

    const winner = isBetterProgress(guestRow, target) ? guestRow : target;

    await tx.questionProgress.update({
      where: { id: target.id },
      data: {
        seenCount: winner.seenCount,
        correctCount: winner.correctCount,
        wrongCount: winner.wrongCount,
        correctStreak: winner.correctStreak,
        attemptsWithCorrect: winner.attemptsWithCorrect,
        masteryLevel: winner.masteryLevel,
        // Ступень 35/60/90 — накопленный результат: для освоенного вопроса
        // сохраняем большую из двух, иначе побеждает запись-победитель.
        reviewStage: mergeReviewStage(
          winner.masteryLevel,
          guestRow.reviewStage,
          target.reviewStage,
        ),
        lastResult: winner.lastResult,
        lastSeenAt: winner.lastSeenAt,
        nextReviewAt: winner.nextReviewAt,
      },
    });
    await tx.questionProgress.delete({ where: { id: guestRow.id } });
  }

  return [...topicIds];
}

async function mergeDailyActivity(
  tx: Prisma.TransactionClient,
  guestId: string,
  userId: string,
): Promise<void> {
  const guestRows = await tx.dailyActivity.findMany({ where: { userId: guestId } });

  for (const guestRow of guestRows) {
    const target = await tx.dailyActivity.findUnique({
      where: { userId_date: { userId, date: guestRow.date } },
    });

    if (!target) {
      await tx.dailyActivity.update({ where: { id: guestRow.id }, data: { userId } });
      continue;
    }

    await tx.dailyActivity.update({
      where: { id: target.id },
      data: {
        xp: { increment: guestRow.xp },
        attempts: { increment: guestRow.attempts },
        answered: { increment: guestRow.answered },
        correct: { increment: guestRow.correct },
      },
    });
    await tx.dailyActivity.delete({ where: { id: guestRow.id } });
  }
}

async function mergeInterests(
  tx: Prisma.TransactionClient,
  guestId: string,
  userId: string,
): Promise<void> {
  const interests = await tx.userInterest.findMany({ where: { userId: guestId } });
  if (interests.length === 0) return;

  await tx.userInterest.createMany({
    data: interests.map((interest) => ({
      userId,
      topicId: interest.topicId,
      weight: interest.weight,
      source: interest.source,
      createdAt: interest.createdAt,
    })),
    skipDuplicates: true,
  });
  await tx.userInterest.deleteMany({ where: { userId: guestId } });
}

export async function mergeGuestProgress(
  guestId: string,
  userId: string,
): Promise<MergeGuestResult> {
  if (!guestId || guestId === userId) return NO_MERGE;

  return prisma.$transaction(async (tx) => {
    // Забираем гостя условно: второй параллельный merge получит 0 строк.
    const claimed = await tx.user.updateMany({
      where: { id: guestId, isGuest: true, deletedAt: null },
      data: { isGuest: false },
    });
    if (claimed.count !== 1) return NO_MERGE;

    // Конфликт «Теста дня»: уникален (userId, dailyDate), поэтому гостевую
    // попытку за ту же дату оставляем в истории без привязки к дню.
    const guestDailyAttempts = await tx.attempt.findMany({
      where: { userId: guestId, dailyDate: { not: null } },
      select: { id: true, dailyDate: true },
    });
    for (const attempt of guestDailyAttempts) {
      if (!attempt.dailyDate) continue;
      const conflict = await tx.attempt.findUnique({
        where: { userId_dailyDate: { userId, dailyDate: attempt.dailyDate } },
        select: { id: true },
      });
      if (conflict) {
        await tx.attempt.update({ where: { id: attempt.id }, data: { dailyDate: null } });
      }
    }

    const movedAttempts = await tx.attempt.updateMany({
      where: { userId: guestId },
      data: { userId },
    });

    const topicIds = await mergeQuestionProgress(tx, guestId, userId);

    // Агрегат темы собирается заново из всех вопросов аккаунта: так неважно,
    // какие строки были у гостя, а какие уже у пользователя.
    await tx.topicProgress.deleteMany({ where: { userId: guestId } });
    if (topicIds.length > 0) {
      await recalculateTopics(tx, userId, topicIds, new Date());
    }

    await mergeDailyActivity(tx, guestId, userId);
    await mergeInterests(tx, guestId, userId);
    await recomputeUserStats(tx, userId);

    // Гость больше не нужен: остатки (согласия и т. п.) удаляются каскадом.
    await tx.user.delete({ where: { id: guestId } });

    return { merged: true, movedAttempts: movedAttempts.count };
  });
}
