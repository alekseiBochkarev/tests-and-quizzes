"use client";

import { Button } from "@/components/ui/Button";
import type { AttemptState } from "@/lib/attempts/service";
import {
  GUESS_WORD_HINT_PENALTY,
  GUESS_WORD_MIN_XP,
  guessWordAttemptXp,
} from "@/lib/questions/guessWord";
import { cn } from "@/lib/utils/cn";

type GuessWordView = NonNullable<AttemptState["questions"][number]["guessWord"]>;

/**
 * Поле ответа для формата «Угадайте слово».
 *
 * Ввод — обычное системное поле: на телефоне экранная клавиатура удобнее
 * нарисованной, а кнопки остаются крупными. Подсказки платные и выдаются по
 * одной; их тексты приходят с сервера только по запросу.
 */
export function GuessWordField({
  questionId,
  guessWord,
  text,
  disabled,
  submitting,
  hintLoading,
  onTextChange,
  onSubmit,
  onRevealHint,
}: {
  questionId: string;
  guessWord: GuessWordView;
  text: string;
  disabled: boolean;
  submitting: boolean;
  hintLoading: boolean;
  onTextChange: (value: string) => void;
  onSubmit: () => void;
  onRevealHint: () => void;
}) {
  const attemptNumber = Math.min(guessWord.attemptsAllowed, guessWord.attemptsUsed + 1);
  const hintsLeft = Math.max(0, guessWord.hintsAllowed - guessWord.hintsUsed);
  const inputId = `guess-word-${questionId}`;

  return (
    <div className="space-y-5">
      {!disabled ? (
        <div className="space-y-1 rounded-control border-2 border-line-strong bg-surface px-4 py-4">
          <p className="text-lg font-bold text-ink">
            Попытка {attemptNumber} из {guessWord.attemptsAllowed}
          </p>
          <p className="text-base leading-relaxed text-ink-soft">
            С первой попытки — до {guessWordAttemptXp(1, false)} баллов, со второй — до{" "}
            {guessWordAttemptXp(2, false)}. Если вопрос пора повторить, награда немного выше. Каждая
            подсказка снимает {GUESS_WORD_HINT_PENALTY} балла, но не меньше {GUESS_WORD_MIN_XP}{" "}
            баллов останется.
          </p>
        </div>
      ) : null}

      {guessWord.revealedHints.length > 0 ? (
        <div className="space-y-2 rounded-control border-l-4 border-accent bg-accent-soft px-4 py-4">
          <p className="text-base font-bold text-ink">Подсказки</p>
          <ul className="space-y-1 text-lg leading-relaxed text-ink">
            {guessWord.revealedHints.map((hint, index) => (
              <li key={`${questionId}-hint-${index}`}>
                <span className="font-semibold">Подсказка {index + 1}. </span>
                {hint}
              </li>
            ))}
          </ul>
          <p className="text-base text-ink-soft">
            Списано за подсказки: {guessWord.hintsUsed * GUESS_WORD_HINT_PENALTY}.
          </p>
        </div>
      ) : null}

      {guessWord.attempts.length > 0 ? (
        <div className="space-y-2">
          <p className="text-base font-semibold text-ink">Ваши попытки</p>
          <ul className="space-y-1 text-lg leading-relaxed">
            {guessWord.attempts.map((attempt, index) => (
              <li key={`${questionId}-attempt-${index}`} className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className={cn("font-bold", attempt.isCorrect ? "text-success" : "text-danger")}
                >
                  {attempt.isCorrect ? "✓" : "✗"}
                </span>
                <span>
                  «{attempt.text}» — {attempt.isCorrect ? "верно" : "неверно"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!disabled ? (
        <>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit();
            }}
          >
            <label htmlFor={inputId} className="block text-lg font-semibold text-ink">
              Ваш ответ
            </label>
            <input
              id={inputId}
              type="text"
              value={text}
              onChange={(event) => onTextChange(event.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="done"
              className="min-h-14 w-full rounded-control border-2 border-line-strong bg-white px-4 py-3 text-xl text-ink"
            />
            <Button
              type="submit"
              fullWidth
              disabled={submitting || !text.trim()}
              aria-label="Проверить слово"
            >
              {submitting ? "Проверяем…" : "Проверить слово"}
            </Button>
          </form>

          <div className="space-y-3 rounded-control border border-line-strong bg-surface px-4 py-4">
            <p className="text-base leading-relaxed text-ink-soft">
              Застряли? Подсказка назовёт первую букву или длину слова. Каждая подсказка снимает 2
              балла.
            </p>
            {hintsLeft > 0 ? (
              <Button
                type="button"
                variant="secondary"
                fullWidth
                onClick={onRevealHint}
                disabled={hintLoading}
              >
                {hintLoading ? "Готовим подсказку…" : `Показать подсказку (осталось ${hintsLeft})`}
              </Button>
            ) : (
              <p className="text-base font-semibold text-ink">Все подсказки использованы.</p>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
