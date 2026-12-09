/**
 * Вычисление интереса к теме по занятиям (LRN-04, docs/05-learning-experience.md §6).
 *
 * Модуль чистый: принимает сигналы и время, возвращает состояние. Хранение —
 * в `lib/topics/personalization.ts`, чтобы формулу можно было проверить без БД.
 *
 * Правила:
 * - сигналы разные по силе: старт темы слабее завершённого теста;
 * - качество ответов умножает сигнал: «прошёл и всё провалил» — не интерес;
 * - вес затухает: половина за 30 дней без активности;
 * - тема показывается только после нескольких сигналов, один клик ничего не решает.
 */

/** Через сколько дней вес сигнала уменьшается вдвое. */
export const AFFINITY_HALF_LIFE_DAYS = 30;

/** Порог, с которого тема считается интересом. */
export const AFFINITY_VISIBLE_SCORE = 0.4;

/** Сколько сигналов нужно, чтобы не делать вывод по одному клику. */
export const AFFINITY_MIN_SIGNALS = 2;

/** Нормировка: вес 3 соответствует уверенному интересу (score = 1). */
export const AFFINITY_SCALE = 3;

const DAY_MS = 86_400_000;

export type AffinitySignals = {
  /** Открытий темы без завершения. */
  started: number;
  /** Завершённых обычных тренировок. */
  completed: number;
  /** Завершённых «Тестов дня». */
  daily: number;
  /** Сумма долей верных ответов: для среднего качества. */
  accuracySum: number;
  /** Сколько завершений дали вклад в `accuracySum`. */
  accuracyCount: number;
};

export type AffinityState = {
  weight: number;
  signalCount: number;
  signals: AffinitySignals;
  updatedAt: Date;
};

export type AffinitySignal =
  | { kind: "started"; at: Date }
  | { kind: "completed"; at: Date; accuracy: number }
  | { kind: "daily"; at: Date; accuracy: number };

export const EMPTY_SIGNALS: AffinitySignals = {
  started: 0,
  completed: 0,
  daily: 0,
  accuracySum: 0,
  accuracyCount: 0,
};

export function emptyAffinityState(at: Date = new Date(0)): AffinityState {
  return { weight: 0, signalCount: 0, signals: { ...EMPTY_SIGNALS }, updatedAt: at };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Во сколько раз уменьшился вес за `elapsedMs`. */
export function decayFactor(from: Date, to: Date): number {
  const elapsed = to.getTime() - from.getTime();
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 1;
  return Math.pow(0.5, elapsed / DAY_MS / AFFINITY_HALF_LIFE_DAYS);
}

/** Базовый вес сигнала до учёта качества. */
export function signalBaseWeight(signal: AffinitySignal, signals: AffinitySignals): number {
  switch (signal.kind) {
    case "started":
      return 0.3;
    case "daily":
      return 1.2;
    case "completed":
      // Повторный заход в тему весит больше первого.
      return signals.completed + signals.daily > 0 ? 1.5 : 1;
  }
}

/** Качество умножает сигнал: 0 верных — 0.3, все верные — 1. */
function qualityFactor(accuracy: number): number {
  return 0.3 + 0.7 * clamp01(accuracy);
}

/** Добавляет сигнал к состоянию, сначала состарив накопленный вес. */
export function applyAffinitySignal(state: AffinityState, signal: AffinitySignal): AffinityState {
  const decayed = state.weight * decayFactor(state.updatedAt, signal.at);
  const base = signalBaseWeight(signal, state.signals);
  const accuracy = signal.kind === "started" ? null : clamp01(signal.accuracy);

  const signals: AffinitySignals = {
    started: state.signals.started + (signal.kind === "started" ? 1 : 0),
    completed: state.signals.completed + (signal.kind === "completed" ? 1 : 0),
    daily: state.signals.daily + (signal.kind === "daily" ? 1 : 0),
    accuracySum: state.signals.accuracySum + (accuracy ?? 0),
    accuracyCount: state.signals.accuracyCount + (accuracy === null ? 0 : 1),
  };

  return {
    weight: decayed + base * (accuracy === null ? 1 : qualityFactor(accuracy)),
    signalCount: state.signalCount + 1,
    signals,
    updatedAt: signal.at,
  };
}

/** Складывает сигналы по возрастанию времени. */
export function foldAffinitySignals(
  signals: AffinitySignal[],
  state: AffinityState = emptyAffinityState(),
): AffinityState {
  return [...signals]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .reduce(applyAffinitySignal, state);
}

/** Текущий вес с учётом затухания до `now`. */
export function affinityWeightAt(state: AffinityState, now: Date): number {
  return state.weight * decayFactor(state.updatedAt, now);
}

/** Оценка интереса 0…1. */
export function affinityScoreAt(state: AffinityState, now: Date): number {
  return clamp01(affinityWeightAt(state, now) / AFFINITY_SCALE);
}

/** Показывать ли тему как интерес. */
export function isAffinityVisible(state: AffinityState, now: Date): boolean {
  return (
    state.signalCount >= AFFINITY_MIN_SIGNALS &&
    affinityScoreAt(state, now) >= AFFINITY_VISIBLE_SCORE
  );
}

/** Средняя доля верных ответов по завершённым тестам, 0…1. */
export function averageAccuracy(signals: AffinitySignals): number {
  if (signals.accuracyCount === 0) return 0;
  return clamp01(signals.accuracySum / signals.accuracyCount);
}

/** Минимум полей попытки, нужный для сигналов. */
export type AttemptForAffinity = {
  mode: string;
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  answers: Array<{
    isCorrect: boolean | null;
    question: { topicId: string };
  }>;
};

export type TopicSignal = {
  topicId: string;
  signal: AffinitySignal;
};

/**
 * Сигналы одной попытки, разложенные по темам.
 *
 * Завершённая попытка даёт сигнал по каждой теме с её точностью; начатая или
 * прерванная — слабый сигнал выбора темы.
 */
export function attemptTopicSignals(attempt: AttemptForAffinity): TopicSignal[] {
  const byTopic = new Map<string, { correct: number; answered: number }>();
  for (const answer of attempt.answers) {
    const bucket = byTopic.get(answer.question.topicId) ?? { correct: 0, answered: 0 };
    if (answer.isCorrect !== null) {
      bucket.answered += 1;
      if (answer.isCorrect) bucket.correct += 1;
    }
    byTopic.set(answer.question.topicId, bucket);
  }

  const signals: TopicSignal[] = [];
  const at = attempt.finishedAt ?? attempt.startedAt;

  for (const [topicId, bucket] of byTopic) {
    if (attempt.status === "COMPLETED") {
      if (bucket.answered === 0) continue;
      signals.push({
        topicId,
        signal: {
          kind: attempt.mode === "DAILY" ? "daily" : "completed",
          at,
          accuracy: bucket.correct / bucket.answered,
        },
      });
    } else {
      signals.push({ topicId, signal: { kind: "started", at: attempt.startedAt } });
    }
  }

  return signals;
}

/** Текст «Почему рекомендовано» для страницы «Мои темы». */
export function describeAffinity(signals: AffinitySignals): string {
  const attempts = signals.completed + signals.daily;
  const accuracy = averageAccuracy(signals);

  if (attempts === 0) {
    return "Вы открывали эту тему";
  }

  const attemptsText = `${attempts} ${pluralize(attempts, ["тест", "теста", "тестов"])}`;
  if (signals.accuracyCount === 0) return attemptsText;

  const percent = Math.round(accuracy * 100);
  return `${attemptsText} · ${percent}% верных ответов`;
}

function pluralize(count: number, forms: [string, string, string]): string {
  const absolute = Math.abs(count) % 100;
  const last = absolute % 10;
  if (absolute > 10 && absolute < 20) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}
