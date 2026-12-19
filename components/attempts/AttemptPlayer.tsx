"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";

import { GuessWordField } from "@/components/attempts/GuessWordField";
import { TopicMark } from "@/components/content/TopicArt";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import type { AttemptState } from "@/lib/attempts/service";
import { questionLevelLabel } from "@/lib/ui/text";
import { isTopicStageThemeKey, resolveTopicTheme } from "@/lib/ui/topicThemes";
import { cn } from "@/lib/utils/cn";

type Question = AttemptState["questions"][number];
type GuessWordView = NonNullable<Question["guessWord"]>;

type Feedback = {
  isCorrect: boolean;
  /** Итог по вопросу: `false` — можно попробовать ещё раз. */
  resolved: boolean;
  correctOptionId: string | null;
  correctText: string | null;
  explanation: string | null;
  xpAwarded: number;
  masteryLevel?: number;
  answeredCount: number;
  correctCount: number;
  /** Мягкое замечание, не влияющее на попытку (например, раскладка). */
  notice: string | null;
  guessWord: GuessWordView | null;
};

type ApiErrorBody = {
  error?: { message?: string };
};

type HintResponse = {
  hint: string;
  hintsUsed: number;
  hintsAllowed: number;
  xpPenalty: number;
};

function storedFeedback(question: Question): Feedback | null {
  if (!question.answered) return null;
  return {
    isCorrect: question.isCorrect === true,
    resolved: true,
    correctOptionId: question.correctOptionId,
    correctText: question.correctText,
    explanation: question.explanation,
    xpAwarded: question.xpAwarded,
    answeredCount: 0,
    correctCount: 0,
    notice: null,
    guessWord: question.guessWord,
  };
}

/**
 * Прохождение тренировки.
 *
 * Ответ отправляется на сервер и проверяется там; до ответа правильный вариант
 * не приходит в браузер. Повторная отправка безопасна: сервер вернёт сохранённый
 * результат и не начислит баллы дважды.
 */
export function AttemptPlayer({ attempt }: { attempt: AttemptState }) {
  const router = useRouter();

  const [questions, setQuestions] = useState<Question[]>(attempt.questions);
  const [answeredCount, setAnsweredCount] = useState(attempt.answeredCount);
  const [correctCount, setCorrectCount] = useState(attempt.correctCount);
  const [currentIndex, setCurrentIndex] = useState(() => {
    const firstUnanswered = attempt.questions.findIndex((question) => !question.answered);
    return firstUnanswered === -1 ? Math.max(0, attempt.questions.length - 1) : firstUnanswered;
  });
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(() => {
    const firstUnanswered = attempt.questions.findIndex((question) => !question.answered);
    if (firstUnanswered !== -1) return null;
    return storedFeedback(attempt.questions[attempt.questions.length - 1]!);
  });
  const [submitting, setSubmitting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [abandoning, setAbandoning] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const question = questions[currentIndex];
  const isGuessWord = question?.type === "GUESS_WORD";
  const guessWord = isGuessWord ? (question?.guessWord ?? null) : null;
  const total = questions.length;
  const title =
    attempt.mode === "DAILY"
      ? "Тест дня"
      : (attempt.quizTitle ?? attempt.topicTitle ?? attempt.categoryTitle ?? "Тренировка");
  const isLast = currentIndex >= total - 1;
  const resumed = attempt.answeredCount > 0;
  const theme = resolveTopicTheme(attempt.topicSlug, attempt.topicThemeKey);
  // У сцены VIS-02 заголовок и прогресс стоят на картине темы: тренировка
  // не выпадает из атмосферы, выбранной на странице темы.
  const stageHead = isTopicStageThemeKey(theme);

  async function submitAnswer() {
    if (!question || feedback) return;

    const isGuessWord = question.type === "GUESS_WORD";
    if (isGuessWord ? !text.trim() : !selectedOptionId) return;

    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/v1/attempts/${attempt.id}/answers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isGuessWord
            ? { questionId: question.id, text: text.trim() }
            : { questionId: question.id, optionId: selectedOptionId },
        ),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
        throw new Error(payload?.error?.message ?? "Не удалось проверить ответ.");
      }

      const payload = (await response.json()) as {
        data: Feedback & { questionCount: number };
      };
      const next = payload.data;

      setAnsweredCount(next.answeredCount);
      setCorrectCount(next.correctCount);

      // «Угадайте слово»: пока попытки не кончились, вопрос остаётся открытым.
      if (isGuessWord && !next.resolved) {
        setQuestions((current) =>
          current.map((item, index) =>
            index === currentIndex ? { ...item, guessWord: next.guessWord } : item,
          ),
        );
        // При подсказке о раскладке текст не стираем: после переключения
        // раскладки достаточно исправить ввод, а не набирать слово заново.
        if (!next.notice) setText("");
        setNotice(next.notice);
        return;
      }

      setFeedback(next);
      setQuestions((current) =>
        current.map((item, index) =>
          index === currentIndex
            ? {
                ...item,
                answered: true,
                selectedOptionId: isGuessWord ? null : selectedOptionId,
                isCorrect: next.isCorrect,
                correctOptionId: next.correctOptionId,
                correctText: next.correctText,
                explanation: next.explanation,
                xpAwarded: next.xpAwarded,
                guessWord: next.guessWord,
              }
            : item,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось проверить ответ.");
    } finally {
      setSubmitting(false);
    }
  }

  /** Подсказка в «Угадайте слово» выдаётся по одной и снимает баллы. */
  async function revealHint() {
    if (!question || question.type !== "GUESS_WORD" || feedback) return;

    setHintLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/v1/attempts/${attempt.id}/hints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: question.id }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
        throw new Error(payload?.error?.message ?? "Не удалось получить подсказку.");
      }

      const payload = (await response.json()) as { data: HintResponse };
      const hint = payload.data;

      setQuestions((current) =>
        current.map((item, index) =>
          index === currentIndex && item.guessWord
            ? {
                ...item,
                guessWord: {
                  ...item.guessWord,
                  hintsUsed: hint.hintsUsed,
                  revealedHints: [...item.guessWord.revealedHints, hint.hint],
                },
              }
            : item,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось получить подсказку.");
    } finally {
      setHintLoading(false);
    }
  }

  function goNext() {
    const nextIndex = questions.findIndex((item, index) => index > currentIndex && !item.answered);
    const target = nextIndex === -1 ? Math.min(total - 1, currentIndex + 1) : nextIndex;

    setCurrentIndex(target);
    setSelectedOptionId(null);
    setText("");
    setNotice(null);
    setFeedback(null);
    setError(null);
  }

  async function finish() {
    setFinishing(true);
    setError(null);

    try {
      const response = await fetch(`/api/v1/attempts/${attempt.id}/finish`, { method: "POST" });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
        throw new Error(payload?.error?.message ?? "Не удалось завершить тренировку.");
      }
      router.push(`/attempts/${attempt.id}/result`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось завершить тренировку.");
      setFinishing(false);
    }
  }

  async function abandon() {
    setAbandoning(true);
    setError(null);

    try {
      const response = await fetch(`/api/v1/attempts/${attempt.id}/abandon`, { method: "POST" });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
        throw new Error(payload?.error?.message ?? "Не удалось сохранить прогресс.");
      }
      router.push(`/attempts/${attempt.id}/result`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось сохранить прогресс.");
      setAbandoning(false);
    }
  }

  if (!question) {
    return (
      <Alert variant="error" title="Тренировка пуста">
        В этой тренировке нет вопросов. Вернитесь в{" "}
        <Link href="/tests" className="font-semibold underline underline-offset-4">
          каталог
        </Link>
        .
      </Alert>
    );
  }

  return (
    <div className="attempt-player space-y-6">
      {/*
       * Шапка тренировки. У нейтральных тем и уровня A она стоит в колонке
       * вопроса; у темы со сценой — это плашка цвета сцены во всю ширину
       * окна, а картина лежит подложкой за всей страницей (`.topic-page`
       * в `app/attempts/[id]/page.tsx`). Текст читается на том же фоне,
       * что проверен в unit-тесте палитр.
       */}
      <div className={cn("attempt-head", !stageHead && "mx-auto max-w-3xl")}>
        <div className="attempt-head-body space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="flex items-center gap-2 text-base font-semibold tracking-[0.02em] text-accent normal-case">
              {theme ? <TopicMark theme={theme} className="h-8 w-8" /> : null}
              {title}
            </p>
            <p className="text-lg font-semibold text-ink">
              Вопрос {currentIndex + 1} из {total}
              <span
                className={cn("text-base font-normal text-muted", stageHead ? "inline" : "block")}
              >
                {stageHead ? " · " : ""}Верных ответов: {correctCount}
              </span>
            </p>
          </div>
          <ProgressBar
            value={total > 0 ? (answeredCount / total) * 100 : 0}
            label={`Отвечено ${answeredCount} из ${total}`}
          />
          {resumed ? (
            <p className="text-base text-muted">
              Вы продолжаете тренировку. Уже отвечено: {answeredCount} из {total}.
            </p>
          ) : null}
        </div>
      </div>

      <div className="mx-auto max-w-3xl space-y-6">
        {/* Карточка вопроса всегда белая, независимо от темы: читаемость важнее декора. */}
        <Card className="space-y-5 bg-white">
          <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{question.text}</h1>

          {question.imageUrl ? (
            <figure className="space-y-2">
              {/* Внешние иллюстрации: перенос в собственное хранилище — отдельная задача. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={question.imageUrl}
                alt={question.imageAlt ?? ""}
                loading="lazy"
                className="max-h-80 w-full rounded-card border border-line bg-surface object-contain"
              />
              {question.imageLicense ? (
                <figcaption className="text-base text-muted">
                  Лицензия: {question.imageLicense}.{" "}
                  {question.imageSource ? (
                    <a
                      href={question.imageSource}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-4"
                    >
                      Источник изображения
                    </a>
                  ) : null}
                </figcaption>
              ) : null}
            </figure>
          ) : null}

          {isGuessWord && guessWord ? (
            <GuessWordField
              questionId={question.id}
              guessWord={guessWord}
              text={text}
              disabled={Boolean(feedback) || submitting}
              submitting={submitting}
              hintLoading={hintLoading}
              onTextChange={setText}
              onSubmit={() => void submitAnswer()}
              onRevealHint={() => void revealHint()}
            />
          ) : (
            <fieldset className="space-y-3" disabled={Boolean(feedback) || submitting}>
              <legend className="text-lg font-semibold text-ink">Выберите один вариант</legend>

              {question.options.map((option, optionIndex) => {
                const selected = selectedOptionId === option.id;
                const isCorrectOption = feedback && feedback.correctOptionId === option.id;
                const isWrongSelection = feedback && selected && !feedback.isCorrect;

                return (
                  <label
                    key={option.id}
                    className={cn(
                      "flex min-h-14 cursor-pointer items-start gap-3 rounded-control border-2 px-4 py-3 text-lg leading-snug transition-colors",
                      "border-line-strong bg-surface text-ink hover:bg-accent-soft",
                      selected && !feedback && "border-accent bg-accent-soft",
                      isCorrectOption && "border-success bg-success-soft",
                      isWrongSelection && "border-danger bg-danger-soft",
                      feedback && "cursor-default",
                    )}
                  >
                    <input
                      type="radio"
                      name={`question-${question.id}`}
                      value={option.id}
                      checked={selected}
                      onChange={() => setSelectedOptionId(option.id)}
                      className="mt-1 h-6 w-6 shrink-0 accent-[var(--color-accent)]"
                    />
                    <span>
                      <span className="font-semibold text-muted">{optionIndex + 1}. </span>
                      {option.text}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          )}

          <div aria-live="polite" className="space-y-4">
            {feedback ? (
              <Alert
                variant={feedback.isCorrect ? "success" : "error"}
                title={feedback.isCorrect ? "Верно" : "Неверно"}
              >
                {!feedback.isCorrect && feedback.correctText ? (
                  <p className="font-semibold">Загаданное слово: «{feedback.correctText}».</p>
                ) : null}
                {feedback.explanation ? <p>{feedback.explanation}</p> : null}
                <p className="mt-2 text-base text-ink-soft">
                  {feedback.isCorrect ? "Начислено баллов: " : "Баллы за участие: "}
                  {feedback.xpAwarded}
                  {typeof feedback.masteryLevel === "number" ? (
                    <> · Освоение: {questionLevelLabel(feedback.masteryLevel)}</>
                  ) : null}
                </p>
              </Alert>
            ) : null}

            {notice ? (
              <Alert variant="neutral" title="Обратите внимание">
                {notice}
              </Alert>
            ) : null}

            {error ? (
              <Alert variant="error" title="Что-то не получилось">
                {error}
              </Alert>
            ) : null}
          </div>

          {isGuessWord ? (
            feedback ? (
              isLast || answeredCount >= total ? (
                <Button
                  type="button"
                  onClick={() => void finish()}
                  disabled={finishing}
                  fullWidth
                  className="sm:w-auto"
                >
                  {finishing ? "Подводим итог…" : "Показать результат"}
                </Button>
              ) : (
                <Button type="button" onClick={goNext} fullWidth className="sm:w-auto">
                  Следующий вопрос
                </Button>
              )
            ) : null
          ) : !feedback ? (
            <Button
              type="button"
              onClick={() => void submitAnswer()}
              disabled={!selectedOptionId || submitting}
              fullWidth
              className="sm:w-auto"
            >
              {submitting ? "Проверяем…" : "Ответить"}
            </Button>
          ) : isLast || answeredCount >= total ? (
            <Button
              type="button"
              onClick={() => void finish()}
              disabled={finishing}
              fullWidth
              className="sm:w-auto"
            >
              {finishing ? "Подводим итог…" : "Показать результат"}
            </Button>
          ) : (
            <Button type="button" onClick={goNext} fullWidth className="sm:w-auto">
              Следующий вопрос
            </Button>
          )}
        </Card>

        <div className="space-y-4">
          {confirmExit ? (
            <Card className="space-y-4 border-line-strong">
              <h2 className="text-xl font-bold">Прервать тренировку?</h2>
              <p className="text-base text-ink-soft">
                Ответы, которые вы уже дали, сохранятся, баллы за них останутся. Продолжить эту
                тренировку позже не получится, но можно начать новую.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Button type="button" onClick={() => setConfirmExit(false)} disabled={abandoning}>
                  Продолжить тренировку
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void abandon()}
                  disabled={abandoning}
                >
                  {abandoning ? "Сохраняем…" : "Прервать и выйти"}
                </Button>
              </div>
            </Card>
          ) : (
            <div className={cn(stageHead && "stage-note w-fit")}>
              <Button type="button" variant="quiet" onClick={() => setConfirmExit(true)}>
                Выйти из тренировки
              </Button>
            </div>
          )}

          {error && confirmExit ? (
            <Alert variant="error" title="Не удалось выйти">
              {error}
            </Alert>
          ) : null}
        </div>
      </div>
    </div>
  );
}
