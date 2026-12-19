/**
 * Формат «Угадайте слово» (LRN-07).
 *
 * Модуль чистый: нормализация, сравнение и баллы проверяются unit-тестами без
 * базы. Хранение и API — в `lib/attempts/service.ts`.
 *
 * Правила (docs/tasks/19-topic-personalization.md §3.3):
 * - 2 попытки и 2 подсказки, без таймера;
 * - верно с первой попытки — 10 баллов (12, если вопрос просрочен);
 * - верно со второй — 6 (7);
 * - неверно после всех попыток — 2 балла за участие;
 * - каждая подсказка снимает 2 балла, но не ниже 2.
 */

export const GUESS_WORD_DEFAULT_ATTEMPTS = 2;
export const GUESS_WORD_DEFAULT_HINTS = 2;
export const GUESS_WORD_HINT_PENALTY = 2;
export const GUESS_WORD_MIN_XP = 2;

export type GuessWordPayload = {
  /** Сколько попыток даётся на вопрос. */
  attempts: number;
  /** Сколько подсказок можно взять. */
  hints: number;
  /** Длина ответа, если её не страшно показать. `null` — не показываем. */
  letters: number | null;
};

export type GuessWordAttempt = {
  text: string;
  isCorrect: boolean;
};

export type GuessWordState = {
  attempts: GuessWordAttempt[];
  /** Тексты уже выданных подсказок: они оплачены и должны показываться снова. */
  hints: string[];
};

export const EMPTY_GUESS_WORD_STATE: GuessWordState = { attempts: [], hints: [] };

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

/** Разбирает публичные настройки вопроса: битые значения не ломают страницу. */
export function parseGuessWordPayload(value: unknown): GuessWordPayload {
  const source = (value ?? {}) as Record<string, unknown>;
  // Контракт формата — не больше двух попыток и двух подсказок; шкала баллов
  // и текстовые подсказки рассчитаны именно на них.
  const letters =
    typeof source.letters === "number" &&
    Number.isFinite(source.letters) &&
    source.letters > 0
      ? clampInt(source.letters, 0, 1, 40)
      : null;

  return {
    attempts: clampInt(source.attempts, GUESS_WORD_DEFAULT_ATTEMPTS, 1, GUESS_WORD_DEFAULT_ATTEMPTS),
    hints: clampInt(source.hints, GUESS_WORD_DEFAULT_HINTS, 0, GUESS_WORD_DEFAULT_HINTS),
    letters,
  };
}

/** Разбирает состояние ответа: история попыток и оплаченные подсказки. */
export function parseGuessWordState(value: unknown): GuessWordState {
  const source = (value ?? {}) as Record<string, unknown>;

  const attempts = Array.isArray(source.attempts)
    ? source.attempts
        .filter(
          (item): item is { text: string; isCorrect: boolean } =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as { text?: unknown }).text === "string" &&
            typeof (item as { isCorrect?: unknown }).isCorrect === "boolean",
        )
        .map((item) => ({ text: item.text, isCorrect: item.isCorrect }))
        .slice(0, 10)
    : [];

  const hints = Array.isArray(source.hints)
    ? source.hints.filter((item): item is string => typeof item === "string").slice(0, 5)
    : [];

  return { attempts, hints };
}

/**
 * Нормализация ответа для сравнения: регистр, «ё», кавычки, тире и пробелы не
 * должны решать исход. «Нью-Йорк», «нью йорк» и «НЬЮЙОРК» — одно и то же.
 */
export function normalizeGuessWord(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[«»„“”"'`]/g, "")
    .replace(/[–—−]/g, "-")
    .replace(/[^0-9a-zа-я-]/g, "")
    .replace(/-/g, "");
}

/** Похоже ли, что человек печатает в английской раскладке. */
export function looksLikeLatinLayout(value: string, accepted: readonly string[]): boolean {
  const hasLatin = /[a-z]/i.test(value);
  const hasCyrillic = /[а-яё]/i.test(value);
  if (!hasLatin || hasCyrillic) return false;
  return accepted.some((item) => /[а-яё]/i.test(item));
}

/** Совпадает ли ввод с одним из принятых вариантов. */
export function matchesAccepted(value: string, accepted: readonly string[]): boolean {
  const normalized = normalizeGuessWord(value);
  if (!normalized) return false;
  return accepted.some((item) => normalizeGuessWord(item) === normalized);
}

/**
 * Баллы за верный ответ: первая попытка — полный балл, вторая — часть.
 * `wasDue` — вопрос был просрочен на момент ответа.
 */
export function guessWordAttemptXp(attemptNumber: number, wasDue: boolean): number {
  if (attemptNumber <= 1) return wasDue ? 12 : 10;
  return wasDue ? 7 : 6;
}

/** Итоговые баллы: подсказки уменьшают награду, но не ниже двух баллов. */
export function guessWordXp(base: number, hintsUsed: number): number {
  return Math.max(GUESS_WORD_MIN_XP, base - GUESS_WORD_HINT_PENALTY * Math.max(0, hintsUsed));
}

/** Таблица баллов для шкалы попыток: «10, 6» или «12, 7». */
export function guessWordLadder(attempts: number, wasDue: boolean): number[] {
  return Array.from({ length: Math.max(1, attempts) }, (_, index) =>
    guessWordAttemptXp(index + 1, wasDue),
  );
}

/** Сколько букв в первом принятом варианте: подсказка о длине. */
export function lettersInWord(value: string): number {
  return normalizeGuessWord(value).length;
}

/**
 * Подсказка, если редактор не задал текст: сначала первая буква, затем длина.
 * Ответ и так не раскрывается, а человек получает опору.
 */
export function fallbackHint(index: number, accepted: readonly string[]): string | null {
  const sample = accepted[0];
  if (!sample) return null;

  if (index === 0) {
    const first = sample.trim().charAt(0).toUpperCase();
    return first ? `Слово начинается на «${first}».` : null;
  }

  if (index === 1) {
    const letters = lettersInWord(sample);
    if (letters > 0) return `В слове ${letters} ${pluralizeLetters(letters)}.`;
  }

  return null;
}

function pluralizeLetters(count: number): string {
  const absolute = Math.abs(count) % 100;
  const last = absolute % 10;
  if (absolute > 10 && absolute < 20) return "букв";
  if (last === 1) return "буква";
  if (last >= 2 && last <= 4) return "буквы";
  return "букв";
}

export type GuessWordView = {
  attemptsAllowed: number;
  attemptsUsed: number;
  hintsAllowed: number;
  hintsUsed: number;
  revealedHints: string[];
  /** История ввода: только тексты пользователя, секретов здесь нет. */
  attempts: GuessWordAttempt[];
  lastAttempt: GuessWordAttempt | null;
  letters: number | null;
  canRetry: boolean;
};

/** Публичная проекция вопроса: только то, что можно отдать клиенту. */
export function guessWordView(payload: GuessWordPayload, state: GuessWordState): GuessWordView {
  return {
    attemptsAllowed: payload.attempts,
    attemptsUsed: state.attempts.length,
    hintsAllowed: payload.hints,
    hintsUsed: state.hints.length,
    revealedHints: [...state.hints],
    attempts: state.attempts.map((attempt) => ({ ...attempt })),
    lastAttempt: state.attempts.at(-1) ?? null,
    letters: payload.letters,
    canRetry: state.attempts.length < payload.attempts,
  };
}
