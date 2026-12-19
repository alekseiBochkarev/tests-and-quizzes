import { pluralize } from "@/lib/ui/text";

/**
 * Чистые правила гостевого режима (GST-01/GST-02).
 *
 * Здесь нет обращений к БД и next/*: перенос прогресса и лимит проверяются
 * в сервисах, а решения о том, что считать лучшим результатом, живут тут.
 */

export type ProgressSnapshot = {
  masteryLevel: number;
  lastSeenAt: Date | null;
  seenCount: number;
};

export type ActivitySnapshot = {
  date: Date;
  xp: number;
  attempts: number;
  answered: number;
  correct: number;
};

export type ActivityTotals = {
  xp: number;
  attempts: number;
  answered: number;
  correct: number;
  dailyStreak: number;
  longestStreak: number;
  lastActiveDate: Date | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function dayNumber(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

/**
 * Выбирает запись прогресса по вопросу при слиянии гостя и аккаунта.
 * Порядок: выше освоение → позже `lastSeenAt` → больше показов.
 */
export function isBetterProgress(candidate: ProgressSnapshot, current: ProgressSnapshot): boolean {
  if (candidate.masteryLevel !== current.masteryLevel) {
    return candidate.masteryLevel > current.masteryLevel;
  }

  const candidateSeen = candidate.lastSeenAt?.getTime() ?? 0;
  const currentSeen = current.lastSeenAt?.getTime() ?? 0;
  if (candidateSeen !== currentSeen) return candidateSeen > currentSeen;

  return candidate.seenCount > current.seenCount;
}

/**
 * Складывает активность по дням и пересчитывает серию.
 *
 * `DailyActivity` пишется и за ответы, и за завершение, поэтому сумма `xp`
 * восстанавливает баланс баллов без обращения к отдельным ответам.
 */
export function summarizeActivity(rows: ActivitySnapshot[]): ActivityTotals {
  const byDay = new Map<number, ActivityTotals>();

  for (const row of rows) {
    const day = dayNumber(row.date);
    const current = byDay.get(day);
    if (current) {
      current.xp += row.xp;
      current.attempts += row.attempts;
      current.answered += row.answered;
      current.correct += row.correct;
    } else {
      byDay.set(day, {
        xp: row.xp,
        attempts: row.attempts,
        answered: row.answered,
        correct: row.correct,
        dailyStreak: 0,
        longestStreak: 0,
        lastActiveDate: null,
      });
    }
  }

  // Серия считается по дням с завершённым тестом, как в обычном пути
  // (`nextDailyStreak` обновляется только на завершении попытки). День, где
  // были только ответы прерванной тренировки, серию не продлевает.
  const days = [...byDay.entries()]
    .filter(([, row]) => row.attempts > 0)
    .map(([day]) => day)
    .sort((a, b) => a - b);
  const totals = [...byDay.values()].reduce<ActivityTotals>(
    (sum, row) => ({
      ...sum,
      xp: sum.xp + row.xp,
      attempts: sum.attempts + row.attempts,
      answered: sum.answered + row.answered,
      correct: sum.correct + row.correct,
    }),
    {
      xp: 0,
      attempts: 0,
      answered: 0,
      correct: 0,
      dailyStreak: 0,
      longestStreak: 0,
      lastActiveDate: null,
    },
  );

  if (days.length === 0) return totals;

  let longest = 1;
  let run = 1;
  for (let index = 1; index < days.length; index += 1) {
    run = days[index] === days[index - 1]! + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }

  let current = 1;
  for (let index = days.length - 1; index > 0; index -= 1) {
    if (days[index] !== days[index - 1]! + 1) break;
    current += 1;
  }

  return {
    ...totals,
    dailyStreak: current,
    longestStreak: Math.max(longest, current),
    lastActiveDate: new Date(days[days.length - 1]! * DAY_MS),
  };
}

export function guestLimitReached(count: number, limit: number): boolean {
  return limit > 0 && count >= limit;
}

/** Текст лимита. Склонение учитывает настраиваемое значение. */
export function guestLimitMessage(limit: number): string {
  const tests = pluralize(limit, ["тест", "теста", "тестов"]);
  return `Без аккаунта доступно ${limit} ${tests} в сутки. Сохраните результаты, чтобы продолжать без ограничений.`;
}
