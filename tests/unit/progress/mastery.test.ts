import { describe, expect, it } from "vitest";

import {
  emptyQuestionProgress,
  isDue,
  masteryAfterCorrect,
  masteryAfterWrong,
  MAX_REVIEW_STAGE,
  mergeReviewStage,
  nextQuestionProgress,
  reviewIntervalDays,
  type QuestionProgressState,
} from "@/lib/progress/mastery";
import { addDays } from "@/lib/progress/time";

const now = new Date("2026-11-12T10:00:00.000Z");

function state(overrides: Partial<QuestionProgressState>): QuestionProgressState {
  return { ...emptyQuestionProgress(), ...overrides };
}

describe("nextQuestionProgress: верные ответы", () => {
  it("первый верный ответ даёт mastery 2 и повтор через 3 дня", () => {
    const result = nextQuestionProgress(undefined, { isCorrect: true, now });

    expect(result.masteryAfter).toBe(2);
    expect(result.correctStreak).toBe(1);
    expect(result.attemptsWithCorrect).toBe(1);
    expect(result.seenCount).toBe(1);
    expect(result.wrongCount).toBe(0);
    expect(result.nextReviewAt).toEqual(addDays(now, 3));
  });

  it("второй верный ответ подряд поднимает до 3 и ставит повтор через 7 дней", () => {
    const current = state({
      seenCount: 1,
      correctCount: 1,
      correctStreak: 1,
      attemptsWithCorrect: 1,
      masteryLevel: 2,
      lastSeenAt: addDays(now, -3),
    });

    const result = nextQuestionProgress(current, { isCorrect: true, now });

    expect(result.masteryAfter).toBe(3);
    expect(result.correctStreak).toBe(2);
    expect(result.nextReviewAt).toEqual(addDays(now, 7));
  });

  it("третий верный ответ в разных попытках даёт 4 и повтор через 16 дней", () => {
    const current = state({
      seenCount: 2,
      correctCount: 2,
      correctStreak: 2,
      attemptsWithCorrect: 2,
      masteryLevel: 3,
      lastSeenAt: addDays(now, -7),
    });

    const result = nextQuestionProgress(current, { isCorrect: true, now });

    expect(result.masteryAfter).toBe(4);
    expect(result.attemptsWithCorrect).toBe(3);
    expect(result.nextReviewAt).toEqual(addDays(now, 16));
  });

  it("не поднимает до 4, если верный ответ только в одной попытке", () => {
    const current = state({
      seenCount: 2,
      correctCount: 2,
      correctStreak: 2,
      attemptsWithCorrect: 0,
      masteryLevel: 3,
      lastSeenAt: addDays(now, -1),
    });

    const result = nextQuestionProgress(current, { isCorrect: true, now });

    expect(result.masteryAfter).toBe(3);
  });

  it("поднимает до 5 только после интервала не меньше 7 дней", () => {
    const base = state({
      seenCount: 3,
      correctCount: 3,
      correctStreak: 3,
      attemptsWithCorrect: 3,
      masteryLevel: 4,
      lastSeenAt: addDays(now, -7),
    });

    const result = nextQuestionProgress(base, { isCorrect: true, now });
    expect(result.masteryAfter).toBe(5);
    expect(result.reviewStage).toBe(0);
    expect(result.nextReviewAt).toEqual(addDays(now, 35));
  });

  it("оставляет 4, если с прошлого ответа прошло меньше 7 дней", () => {
    const base = state({
      seenCount: 3,
      correctCount: 3,
      correctStreak: 3,
      attemptsWithCorrect: 3,
      masteryLevel: 4,
      lastSeenAt: addDays(now, -3),
    });

    const result = nextQuestionProgress(base, { isCorrect: true, now });
    expect(result.masteryAfter).toBe(4);
  });
});

describe("nextQuestionProgress: ошибки", () => {
  it.each([
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 3],
    [5, 3],
  ])("mastery %i после ошибки становится %i", (before, after) => {
    const current = state({ masteryLevel: before, correctStreak: 4 });
    expect(masteryAfterWrong(current)).toBe(after);
  });

  it("сбрасывает серию и ставит повтор на завтра", () => {
    const current = state({
      seenCount: 3,
      correctCount: 3,
      correctStreak: 3,
      attemptsWithCorrect: 2,
      masteryLevel: 4,
      lastSeenAt: addDays(now, -20),
    });

    const result = nextQuestionProgress(current, { isCorrect: false, now });

    expect(result.masteryAfter).toBe(3);
    expect(result.correctStreak).toBe(0);
    expect(result.wrongCount).toBe(1);
    expect(result.nextReviewAt).toEqual(addDays(now, 1));
    expect(result.attemptsWithCorrect).toBe(2);
  });
});

describe("интервалы освоенного вопроса (LRN-03)", () => {
  function mastered(stage: number): QuestionProgressState {
    return state({
      seenCount: 4,
      correctCount: 4,
      correctStreak: 4,
      attemptsWithCorrect: 4,
      masteryLevel: 5,
      reviewStage: stage,
      lastSeenAt: addDays(now, -35),
    });
  }

  it("ступень растит интервал 35 → 60 → 90 дней", () => {
    const first = nextQuestionProgress(mastered(0), { isCorrect: true, now });
    expect(first.reviewStage).toBe(1);
    expect(first.nextReviewAt).toEqual(addDays(now, 60));

    const second = nextQuestionProgress(mastered(1), { isCorrect: true, now });
    expect(second.reviewStage).toBe(2);
    expect(second.nextReviewAt).toEqual(addDays(now, 90));

    const third = nextQuestionProgress(mastered(2), { isCorrect: true, now });
    expect(third.reviewStage).toBe(2);
    expect(third.nextReviewAt).toEqual(addDays(now, 90));
  });

  it("ошибка сбрасывает ступень и возвращает повтор на завтра", () => {
    const result = nextQuestionProgress(mastered(2), { isCorrect: false, now });

    expect(result.masteryAfter).toBe(3);
    expect(result.reviewStage).toBe(0);
    expect(result.nextReviewAt).toEqual(addDays(now, 1));
  });

  it("после ошибки освоение снова начинается с 35 дней", () => {
    const relearned = nextQuestionProgress(
      state({
        masteryLevel: 4,
        correctStreak: 2,
        attemptsWithCorrect: 4,
        lastSeenAt: addDays(now, -7),
      }),
      { isCorrect: true, now },
    );

    expect(relearned.masteryAfter).toBe(5);
    expect(relearned.reviewStage).toBe(0);
    expect(relearned.nextReviewAt).toEqual(addDays(now, 35));
  });

  it("для неосвоенных вопросов ступень равна 0", () => {
    const result = nextQuestionProgress(state({ masteryLevel: 3, reviewStage: 2 }), {
      isCorrect: true,
      now,
    });

    expect(result.masteryAfter).toBe(3);
    expect(result.reviewStage).toBe(0);
  });

  it("reviewIntervalDays держит ступень в границах лестницы", () => {
    expect(reviewIntervalDays(5, 0)).toBe(35);
    expect(reviewIntervalDays(5, 1)).toBe(60);
    expect(reviewIntervalDays(5, 2)).toBe(90);
    expect(reviewIntervalDays(5, 99)).toBe(90);
    expect(reviewIntervalDays(5, -1)).toBe(35);
    expect(MAX_REVIEW_STAGE).toBe(2);
  });
});

describe("mergeReviewStage", () => {
  it("у освоенного вопроса оставляет большую ступень", () => {
    expect(mergeReviewStage(5, 0, 2)).toBe(2);
    expect(mergeReviewStage(5, 2, 1)).toBe(2);
  });

  it("для неосвоенного вопроса сбрасывает ступень", () => {
    expect(mergeReviewStage(4, 2, 2)).toBe(0);
  });
});

describe("masteryAfterCorrect: границы", () => {
  it("для mastery 5 остаётся 5", () => {
    const current = state({ masteryLevel: 5, correctStreak: 10 });
    expect(masteryAfterCorrect(current, now)).toBe(5);
  });

  it("isDue сравнивает дату повторения с текущим моментом", () => {
    expect(isDue({ nextReviewAt: addDays(now, -1) }, now)).toBe(true);
    expect(isDue({ nextReviewAt: addDays(now, 1) }, now)).toBe(false);
    expect(isDue({ nextReviewAt: null }, now)).toBe(false);
  });
});
