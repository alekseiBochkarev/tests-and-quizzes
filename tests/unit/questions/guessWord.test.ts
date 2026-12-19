import { describe, expect, it } from "vitest";

import {
  EMPTY_GUESS_WORD_STATE,
  GUESS_WORD_DEFAULT_ATTEMPTS,
  GUESS_WORD_DEFAULT_HINTS,
  fallbackHint,
  guessWordAttemptXp,
  guessWordLadder,
  guessWordView,
  guessWordXp,
  lettersInWord,
  looksLikeLatinLayout,
  matchesAccepted,
  normalizeGuessWord,
  parseGuessWordPayload,
  parseGuessWordState,
} from "@/lib/questions/guessWord";

describe("normalizeGuessWord", () => {
  it("не различает регистр, «ё» и лишние знаки", () => {
    expect(normalizeGuessWord("  Ёлка ")).toBe("елка");
    expect(normalizeGuessWord("НЬЮ-ЙОРК")).toBe("ньюйорк");
    expect(normalizeGuessWord("«Нью–Йорк»")).toBe("ньюйорк");
    expect(normalizeGuessWord("санкт-петербург")).toBe("санктпетербург");
  });

  it("убирает пробелы и кавычки", () => {
    expect(normalizeGuessWord("дом  культуры")).toBe("домкультуры");
    expect(normalizeGuessWord("“эхо”")).toBe("эхо");
  });

  it("возвращает пустую строку для пустого ввода", () => {
    expect(normalizeGuessWord("   ")).toBe("");
    expect(normalizeGuessWord("—")).toBe("");
  });
});

describe("matchesAccepted", () => {
  it("принимает варианты написания", () => {
    expect(matchesAccepted("Радуга", ["радуга"])).toBe(true);
    expect(matchesAccepted("РАДУГА", ["радуга"])).toBe(true);
    expect(matchesAccepted("ёлка", ["елка"])).toBe(true);
    expect(matchesAccepted("нью йорк", ["Нью-Йорк"])).toBe(true);
  });

  it("не принимает пустой ввод и другие слова", () => {
    expect(matchesAccepted("   ", ["радуга"])).toBe(false);
    expect(matchesAccepted("радужка", ["радуга"])).toBe(false);
    expect(matchesAccepted("радуга", [])).toBe(false);
  });
});

describe("looksLikeLatinLayout", () => {
  it("видит латиницу там, где ждут кириллицу", () => {
    expect(looksLikeLatinLayout("rhfdybz", ["радуга"])).toBe(true);
  });

  it("не мешает смешанному вводу и латинскому ответу", () => {
    expect(looksLikeLatinLayout("радуга", ["радуга"])).toBe(false);
    expect(looksLikeLatinLayout("радуга-2", ["радуга"])).toBe(false);
    expect(looksLikeLatinLayout("london", ["london"])).toBe(false);
  });
});

describe("parseGuessWordPayload", () => {
  it("подставляет безопасные значения по умолчанию", () => {
    expect(parseGuessWordPayload(null)).toEqual({
      attempts: GUESS_WORD_DEFAULT_ATTEMPTS,
      hints: GUESS_WORD_DEFAULT_HINTS,
      letters: null,
    });
  });

  it("ограничивает попытки и подсказки контрактом формата (2 и 2)", () => {
    expect(parseGuessWordPayload({ attempts: 0, hints: 99 })).toEqual({
      attempts: 1,
      hints: 2,
      letters: null,
    });
    expect(parseGuessWordPayload({ attempts: 3.7, hints: "1", letters: 9 })).toEqual({
      attempts: 2,
      hints: 1,
      letters: 9,
    });
  });

  it("не показывает нулевую или отрицательную длину", () => {
    expect(parseGuessWordPayload({ letters: 0 }).letters).toBeNull();
    expect(parseGuessWordPayload({ letters: -5 }).letters).toBeNull();
  });

  it("не превращает строки и булевы в длину слова", () => {
    expect(parseGuessWordPayload({ letters: "6" }).letters).toBeNull();
    expect(parseGuessWordPayload({ letters: true }).letters).toBeNull();
  });
});

describe("parseGuessWordState", () => {
  it("возвращает пустое состояние для мусора", () => {
    expect(parseGuessWordState(null)).toEqual(EMPTY_GUESS_WORD_STATE);
    expect(parseGuessWordState({ attempts: "нет", hints: 42 })).toEqual(EMPTY_GUESS_WORD_STATE);
  });

  it("оставляет только корректные попытки и подсказки", () => {
    const state = parseGuessWordState({
      attempts: [
        { text: "радуга", isCorrect: false },
        { text: 7, isCorrect: true },
        { text: "эхо" },
      ],
      hints: ["Первая буква «Р».", 12],
    });

    expect(state).toEqual({
      attempts: [{ text: "радуга", isCorrect: false }],
      hints: ["Первая буква «Р»."],
    });
  });
});

describe("баллы", () => {
  it("даёт полный балл с первой попытки и часть — со второй", () => {
    expect(guessWordAttemptXp(1, false)).toBe(10);
    expect(guessWordAttemptXp(2, false)).toBe(6);
  });

  it("добавляет бонус за просроченный вопрос", () => {
    expect(guessWordAttemptXp(1, true)).toBe(12);
    expect(guessWordAttemptXp(2, true)).toBe(7);
  });

  it("снимает по 2 балла за подсказку, но не ниже 2", () => {
    expect(guessWordXp(10, 0)).toBe(10);
    expect(guessWordXp(10, 1)).toBe(8);
    expect(guessWordXp(6, 2)).toBe(2);
    expect(guessWordXp(2, 5)).toBe(2);
  });

  it("строит шкалу баллов по числу попыток", () => {
    expect(guessWordLadder(2, false)).toEqual([10, 6]);
    expect(guessWordLadder(2, true)).toEqual([12, 7]);
  });
});

describe("подсказки", () => {
  it("считает буквы по нормализованному слову", () => {
    expect(lettersInWord("Нью-Йорк")).toBe(7);
    expect(lettersInWord("ёлка")).toBe(4);
  });

  it("даёт первую букву и длину, если редактор не задал текст", () => {
    expect(fallbackHint(0, ["радуга"])).toBe("Слово начинается на «Р».");
    expect(fallbackHint(1, ["радуга"])).toBe("В слове 6 букв.");
    expect(fallbackHint(2, ["радуга"])).toBeNull();
    expect(fallbackHint(0, [])).toBeNull();
  });

  it("склоняет слово «буква» по числу", () => {
    expect(fallbackHint(1, ["эхо"])).toBe("В слове 3 буквы.");
    expect(fallbackHint(1, ["компас"])).toBe("В слове 6 букв.");
    expect(fallbackHint(1, ["лимон"])).toBe("В слове 5 букв.");
  });
});

describe("guessWordView", () => {
  it("не раскрывает ответ и показывает только ввод пользователя", () => {
    const view = guessWordView(
      { attempts: 2, hints: 2, letters: null },
      {
        attempts: [{ text: "радужка", isCorrect: false }],
        hints: ["Слово начинается на «Р»."],
      },
    );

    expect(view).toEqual({
      attemptsAllowed: 2,
      attemptsUsed: 1,
      hintsAllowed: 2,
      hintsUsed: 1,
      revealedHints: ["Слово начинается на «Р»."],
      attempts: [{ text: "радужка", isCorrect: false }],
      lastAttempt: { text: "радужка", isCorrect: false },
      letters: null,
      canRetry: true,
    });
    expect(JSON.stringify(view)).not.toContain("радуга");
  });

  it("закрывает попытки, когда лимит исчерпан", () => {
    const view = guessWordView(
      { attempts: 2, hints: 0, letters: null },
      {
        attempts: [
          { text: "один", isCorrect: false },
          { text: "два", isCorrect: false },
        ],
        hints: [],
      },
    );

    expect(view.canRetry).toBe(false);
    expect(view.lastAttempt?.text).toBe("два");
  });
});
