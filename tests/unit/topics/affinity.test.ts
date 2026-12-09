import { describe, expect, it } from "vitest";

import {
  AFFINITY_HALF_LIFE_DAYS,
  AFFINITY_VISIBLE_SCORE,
  affinityScoreAt,
  applyAffinitySignal,
  attemptTopicSignals,
  averageAccuracy,
  decayFactor,
  describeAffinity,
  emptyAffinityState,
  foldAffinitySignals,
  isAffinityVisible,
  type AffinitySignal,
} from "@/lib/topics/affinity";

const DAY = 86_400_000;
const AT = new Date("2026-12-01T10:00:00.000Z");
const days = (count: number) => new Date(AT.getTime() + count * DAY);

function completed(at: Date, accuracy: number): AffinitySignal {
  return { kind: "completed", at, accuracy };
}

describe("затухание интереса", () => {
  it("за 30 дней вес уменьшается вдвое", () => {
    expect(decayFactor(AT, days(AFFINITY_HALF_LIFE_DAYS))).toBeCloseTo(0.5, 6);
    expect(decayFactor(AT, days(AFFINITY_HALF_LIFE_DAYS * 2))).toBeCloseTo(0.25, 6);
  });

  it("не увеличивает вес при движении назад во времени", () => {
    expect(decayFactor(AT, new Date(AT.getTime() - DAY))).toBe(1);
  });
});

describe("сигналы интереса", () => {
  it("одно открытие темы не делает её интересом", () => {
    const state = foldAffinitySignals([{ kind: "started", at: AT }]);

    expect(state.signalCount).toBe(1);
    expect(isAffinityVisible(state, AT)).toBe(false);
  });

  it("один завершённый тест без повторного захода ещё не интерес", () => {
    const state = foldAffinitySignals([completed(AT, 1)]);

    expect(affinityScoreAt(state, AT)).toBeCloseTo(1 / 3, 5);
    expect(isAffinityVisible(state, AT)).toBe(false);
  });

  it("два завершённых теста открывают тему", () => {
    const state = foldAffinitySignals([completed(AT, 1), completed(days(1), 1)]);

    expect(state.signalCount).toBe(2);
    expect(isAffinityVisible(state, days(1))).toBe(true);
    expect(affinityScoreAt(state, days(1))).toBeGreaterThanOrEqual(AFFINITY_VISIBLE_SCORE);
  });

  it("повторный заход весит больше первого теста", () => {
    const first = applyAffinitySignal(emptyAffinityState(AT), completed(AT, 1));
    const second = applyAffinitySignal(first, completed(AT, 1));

    expect(second.weight - first.weight).toBeCloseTo(1.5, 5);
  });

  it("провальные тесты не создают интерес", () => {
    const state = foldAffinitySignals([completed(AT, 0), completed(days(1), 0)]);

    expect(isAffinityVisible(state, days(1))).toBe(false);
  });

  it("«Тест дня» весит чуть больше обычной тренировки", () => {
    const training = foldAffinitySignals([completed(AT, 1)]);
    const daily = foldAffinitySignals([{ kind: "daily", at: AT, accuracy: 1 }]);

    expect(daily.weight).toBeGreaterThan(training.weight);
  });

  it("интерес угасает без занятий", () => {
    const state = foldAffinitySignals([completed(AT, 1), completed(days(1), 1)]);

    expect(isAffinityVisible(state, days(1))).toBe(true);
    expect(isAffinityVisible(state, days(120))).toBe(false);
  });

  it("не зависит от порядка сигналов на входе", () => {
    const signals = [completed(days(2), 0.5), completed(AT, 1), completed(days(1), 0.8)];

    const forward = foldAffinitySignals(signals);
    const backward = foldAffinitySignals([...signals].reverse());

    expect(backward.weight).toBeCloseTo(forward.weight, 6);
    expect(backward.signalCount).toBe(forward.signalCount);
  });
});

describe("средняя точность", () => {
  it("считается только по завершённым тестам", () => {
    const state = foldAffinitySignals([completed(AT, 1), completed(days(1), 0.5)]);

    expect(averageAccuracy(state.signals)).toBeCloseTo(0.75, 5);
  });

  it("без завершённых тестов равна нулю", () => {
    const state = foldAffinitySignals([{ kind: "started", at: AT }]);

    expect(averageAccuracy(state.signals)).toBe(0);
  });
});

describe("сигналы попытки", () => {
  const base = {
    startedAt: AT,
    finishedAt: days(0.01),
  };

  it("завершённая попытка даёт сигнал по каждой теме с точностью", () => {
    const signals = attemptTopicSignals({
      ...base,
      mode: "TRAINING",
      status: "COMPLETED",
      answers: [
        { isCorrect: true, question: { topicId: "history" } },
        { isCorrect: false, question: { topicId: "history" } },
        { isCorrect: true, question: { topicId: "cinema" } },
      ],
    });

    expect(signals).toHaveLength(2);
    const history = signals.find((item) => item.topicId === "history");
    expect(history?.signal).toMatchObject({ kind: "completed", accuracy: 0.5 });
    const cinema = signals.find((item) => item.topicId === "cinema");
    expect(cinema?.signal).toMatchObject({ kind: "completed", accuracy: 1 });
  });

  it("«Тест дня» помечается отдельным сигналом", () => {
    const signals = attemptTopicSignals({
      ...base,
      mode: "DAILY",
      status: "COMPLETED",
      answers: [{ isCorrect: true, question: { topicId: "history" } }],
    });

    expect(signals[0]?.signal.kind).toBe("daily");
  });

  it("начатая попытка даёт только слабый сигнал выбора темы", () => {
    const signals = attemptTopicSignals({
      ...base,
      mode: "TRAINING",
      status: "IN_PROGRESS",
      answers: [{ isCorrect: null, question: { topicId: "history" } }],
    });

    expect(signals).toEqual([{ topicId: "history", signal: { kind: "started", at: AT } }]);
  });

  it("не учитывает незавершённую попытку как завершённую", () => {
    const state = foldAffinitySignals(
      attemptTopicSignals({
        ...base,
        mode: "TRAINING",
        status: "ABANDONED",
        answers: [{ isCorrect: true, question: { topicId: "history" } }],
      }).map((item) => item.signal),
    );

    expect(state.signals.completed).toBe(0);
    expect(state.signals.started).toBe(1);
  });
});

describe("объяснение для «Моих тем»", () => {
  it("называет число тестов и точность", () => {
    const state = foldAffinitySignals([completed(AT, 0.8), completed(days(1), 1)]);

    expect(describeAffinity(state.signals)).toBe("2 теста · 90% верных ответов");
  });

  it("для открытой темы без завершений говорит только об открытии", () => {
    const state = foldAffinitySignals([{ kind: "started", at: AT }]);

    expect(describeAffinity(state.signals)).toBe("Вы открывали эту тему");
  });

  it("склоняет слово «тест»", () => {
    const one = foldAffinitySignals([completed(AT, 1)]);
    const five = foldAffinitySignals([1, 2, 3, 4, 5].map((day) => completed(days(day), 1)));

    expect(describeAffinity(one.signals)).toContain("1 тест");
    expect(describeAffinity(five.signals)).toContain("5 тестов");
  });
});
