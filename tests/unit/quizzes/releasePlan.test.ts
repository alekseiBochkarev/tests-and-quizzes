import { describe, expect, it } from "vitest";

import {
  QUIZ_MAX_QUESTIONS,
  QUIZ_MIN_QUESTIONS,
  RELEASES_PER_TOPIC,
  buildReleaseIndexes,
} from "@/lib/quizzes/releasePlan";

function expectDisjoint(releases: number[][]): void {
  const all = releases.flat();
  expect(new Set(all).size).toBe(all.length);
}

describe("buildReleaseIndexes", () => {
  it("не собирает выпуски, если вопросов меньше десяти", () => {
    expect(buildReleaseIndexes(0)).toEqual([]);
    expect(buildReleaseIndexes(1)).toEqual([]);
    expect(buildReleaseIndexes(QUIZ_MIN_QUESTIONS - 1)).toEqual([]);
  });

  it("не принимает нецелое или отрицательное число вопросов", () => {
    expect(buildReleaseIndexes(-60)).toEqual([]);
    expect(buildReleaseIndexes(20.5)).toEqual([]);
  });

  it("делит 60 вопросов на три выпуска по 12 без пересечений", () => {
    const releases = buildReleaseIndexes(60);

    expect(releases).toHaveLength(RELEASES_PER_TOPIC);
    expect(releases.map((release) => release.length)).toEqual([12, 12, 12]);
    expectDisjoint(releases);
    expect(Math.max(...releases.flat())).toBeLessThan(60);
  });

  it("в каждом выпуске партии по 60 вопросов — по два вопроса из шести блоков", () => {
    const releases = buildReleaseIndexes(60);

    for (const release of releases) {
      const byBlock = Array.from({ length: 6 }, (_, block) =>
        release.filter((index) => Math.floor(index / 10) === block),
      );
      expect(byBlock.map((block) => block.length)).toEqual([2, 2, 2, 2, 2, 2]);
    }
  });

  it("делит 30 вопросов на три выпуска по 10 без остатка", () => {
    const releases = buildReleaseIndexes(30);

    expect(releases.map((release) => release.length)).toEqual([10, 10, 10]);
    expectDisjoint(releases);
    expect(new Set(releases.flat()).size).toBe(30);
  });

  it("из 25 вопросов собирает два полных выпуска, лишние оставляет тренировке", () => {
    const releases = buildReleaseIndexes(25);

    expect(releases).toHaveLength(2);
    expect(releases.every((release) => release.length >= QUIZ_MIN_QUESTIONS)).toBe(true);
    expect(releases.every((release) => release.length <= QUIZ_MAX_QUESTIONS)).toBe(true);
    expectDisjoint(releases);
    expect(Math.max(...releases.flat())).toBeLessThan(25);
  });

  it("на границах минимума собирает один выпуск нужного размера", () => {
    expect(buildReleaseIndexes(QUIZ_MIN_QUESTIONS)).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]);

    const eleven = buildReleaseIndexes(11);
    expect(eleven).toHaveLength(1);
    expect(eleven[0]).toHaveLength(11);

    const twelve = buildReleaseIndexes(12);
    expect(twelve).toHaveLength(1);
    expect(twelve[0]).toHaveLength(QUIZ_MAX_QUESTIONS);
  });

  it("не собирает больше трёх выпусков даже при большом запасе вопросов", () => {
    const releases = buildReleaseIndexes(140);

    expect(releases).toHaveLength(RELEASES_PER_TOPIC);
    expect(releases.map((release) => release.length)).toEqual([12, 12, 12]);
    expectDisjoint(releases);
  });

  it("возвращает индексы в порядке источника", () => {
    for (const release of buildReleaseIndexes(60)) {
      expect(release).toEqual([...release].sort((left, right) => left - right));
    }
  });
});
