import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/db";
import {
  affinityScoreAt,
  applyAffinitySignal,
  attemptTopicSignals,
  describeAffinity,
  emptyAffinityState,
  isAffinityVisible,
  type AffinitySignal,
  type AffinitySignals,
  type AffinityState,
} from "@/lib/topics/affinity";

/**
 * Хранение вычисленных интересов к темам (LRN-04).
 *
 * Интересы не спрашивают у человека, а собирают из его занятий. Ручного
 * выбора нет: таблица — только наблюдения, которые можно сбросить и отключить.
 *
 * Пересчёт идёт из попыток целиком (`rebuildTopicAffinities`), а не
 * инкрементально: так гостевой перенос, повторная отправка и правки истории
 * не дают двойного счёта. История одного человека невелика, поэтому полный
 * пересчёт дешевле, чем поиск расхождений.
 */

export type TopicAffinityView = {
  topicId: string;
  slug: string;
  title: string;
  categoryTitle: string;
  score: number;
  reason: string;
};

export type TopicAffinitySummary = {
  enabled: boolean;
  topics: TopicAffinityView[];
};

/** Ограничение на выдачу: больше двенадцати тем человеку не нужно. */
const MAX_TOPICS = 12;

function toFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Разбирает JSON из БД: старые или битые значения не должны ломать страницу. */
export function parseSignals(value: unknown): AffinitySignals {
  const source = (value ?? {}) as Record<string, unknown>;
  return {
    started: Math.max(0, toFiniteNumber(source.started)),
    completed: Math.max(0, toFiniteNumber(source.completed)),
    daily: Math.max(0, toFiniteNumber(source.daily)),
    accuracySum: Math.max(0, toFiniteNumber(source.accuracySum)),
    accuracyCount: Math.max(0, toFiniteNumber(source.accuracyCount)),
  };
}

export function signalsForStorage(signals: AffinitySignals): Prisma.InputJsonValue {
  return {
    started: signals.started,
    completed: signals.completed,
    daily: signals.daily,
    accuracySum: signals.accuracySum,
    accuracyCount: signals.accuracyCount,
  };
}

type AffinityRow = {
  weight: number;
  signalCount: number;
  signals: unknown;
  lastSignalAt: Date;
};

export function stateFromRow(row: AffinityRow): AffinityState {
  return {
    weight: row.weight,
    signalCount: row.signalCount,
    signals: parseSignals(row.signals),
    updatedAt: row.lastSignalAt,
  };
}

/** Сколько тем человек реально выбирает: для «Моих тем» и рекомендаций. */
export async function getTopicAffinitySummary(
  userId: string,
  now: Date = new Date(),
): Promise<TopicAffinitySummary> {
  const [user, rows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { topicPersonalization: true },
    }),
    prisma.topicAffinity.findMany({
      where: { userId },
      orderBy: { weight: "desc" },
      include: {
        topic: {
          select: {
            slug: true,
            title: true,
            category: { select: { title: true } },
          },
        },
      },
    }),
  ]);

  const topics = rows
    .map((row) => {
      const state = stateFromRow(row);
      return { row, state, score: affinityScoreAt(state, now) };
    })
    .filter((item) => isAffinityVisible(item.state, now))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_TOPICS)
    .map(({ row, state, score }) => ({
      topicId: row.topicId,
      slug: row.topic.slug,
      title: row.topic.title,
      categoryTitle: row.topic.category.title,
      score,
      reason: describeAffinity(state.signals),
    }));

  return { enabled: user?.topicPersonalization ?? true, topics };
}

/**
 * Оценки интереса для рекомендаций и отбора вопросов: только темы, которые
 * прошли порог. Если человек отключил подбор — пусто, порядок нейтральный.
 */
export async function getAffinityScores(
  userId: string,
  now: Date = new Date(),
): Promise<Map<string, number>> {
  const [user, rows] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { topicPersonalization: true },
    }),
    prisma.topicAffinity.findMany({
      where: { userId },
      select: { topicId: true, weight: true, signalCount: true, signals: true, lastSignalAt: true },
    }),
  ]);

  const scores = new Map<string, number>();
  if (user && user.topicPersonalization === false) return scores;

  for (const row of rows) {
    const state = stateFromRow(row);
    if (!isAffinityVisible(state, now)) continue;
    scores.set(row.topicId, affinityScoreAt(state, now));
  }

  return scores;
}

export async function setTopicPersonalization(userId: string, enabled: boolean): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { topicPersonalization: enabled } });
}

/** Сброс наблюдений: тесты, прогресс и результаты остаются. */
export async function resetTopicAffinities(userId: string, now: Date = new Date()): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Время сброса отсекает старые попытки: иначе следующий тест восстановил бы
    // наблюдения из всей истории.
    await tx.user.update({ where: { id: userId }, data: { affinityResetAt: now } });
    await tx.topicAffinity.deleteMany({ where: { userId } });
  });
}

/**
 * Полный пересчёт по истории попыток. Вызывается в той же транзакции, что
 * создаёт или завершает попытку, и при переносе гостевого прогресса.
 */
export async function rebuildTopicAffinities(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { affinityResetAt: true },
  });

  const attempts = await tx.attempt.findMany({
    where: {
      userId,
      // После сброса наблюдений старая история не возвращается.
      ...(user?.affinityResetAt ? { startedAt: { gte: user.affinityResetAt } } : {}),
    },
    select: {
      mode: true,
      status: true,
      startedAt: true,
      finishedAt: true,
      answers: {
        select: {
          isCorrect: true,
          question: { select: { topicId: true } },
        },
      },
    },
  });

  // Собираем сигналы по темам: внутри темы порядок восстанавливается по времени.
  const signalsByTopic = new Map<string, AffinitySignal[]>();
  for (const attempt of attempts) {
    for (const { topicId, signal } of attemptTopicSignals(attempt)) {
      const list = signalsByTopic.get(topicId) ?? [];
      list.push(signal);
      signalsByTopic.set(topicId, list);
    }
  }

  const states = new Map<string, AffinityState>();
  for (const [topicId, signals] of signalsByTopic) {
    const state = signals
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .reduce(applyAffinitySignal, emptyAffinityState());
    states.set(topicId, state);
  }

  for (const [topicId, state] of states) {
    const data = {
      weight: state.weight,
      signalCount: state.signalCount,
      signals: signalsForStorage(state.signals),
      lastSignalAt: state.updatedAt,
    };
    await tx.topicAffinity.upsert({
      where: { userId_topicId: { userId, topicId } },
      create: { userId, topicId, ...data },
      update: data,
    });
  }

  const keep = [...states.keys()];
  await tx.topicAffinity.deleteMany({
    where: keep.length > 0 ? { userId, topicId: { notIn: keep } } : { userId },
  });
}
