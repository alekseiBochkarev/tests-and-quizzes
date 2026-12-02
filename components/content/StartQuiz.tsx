"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { questionWord } from "@/lib/ui/text";

type ApiErrorBody = {
  error?: { code?: string; message?: string };
};

/**
 * Запуск готового выпуска.
 *
 * Выпуск всегда идёт целиком: количество вопросов задано набором, поэтому
 * выбора длины здесь нет. Без входа сервер создаёт гостя (GST-01), а при
 * входе прогресс гостя переносится на аккаунт.
 */
export function StartQuiz({
  quizId,
  questionCount,
  isRegistered,
}: {
  quizId: string;
  questionCount: number;
  isRegistered: boolean;
}) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);

  async function start() {
    setStarting(true);
    setError(null);
    setLimitReached(false);

    try {
      const response = await fetch("/api/v1/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quizId, mode: "TRAINING" }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
        if (payload?.error?.code === "guest_limit") setLimitReached(true);
        throw new Error(payload?.error?.message ?? "Не удалось начать выпуск.");
      }

      const payload = (await response.json()) as { data: { attemptId: string } };
      router.push(`/attempts/${payload.data.attemptId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось начать выпуск.");
      setStarting(false);
    }
  }

  return (
    <Card className="space-y-5">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Начать выпуск</h2>
        <p className="text-base text-ink-soft">
          В выпуске {questionCount} {questionWord(questionCount)} с объяснениями после каждого
          ответа. Без таймера — можно отвечать спокойно.
        </p>
      </div>

      {!isRegistered ? (
        <Alert variant="neutral" title="Можно без регистрации">
          Пройдите выпуск как гость. Результат сохранится на этом устройстве; аккаунт нужен, чтобы
          не потерять его и вернуться с другого устройства.
        </Alert>
      ) : null}

      {limitReached ? (
        <Alert variant="neutral" title="Пора сохранить результаты">
          <p>{error}</p>
          <div className="mt-3">
            <Button href="/register" variant="secondary">
              Сохранить результаты
            </Button>
          </div>
        </Alert>
      ) : error ? (
        <Alert variant="error" title="Не получилось начать">
          {error}
        </Alert>
      ) : null}

      <Button type="button" onClick={() => void start()} disabled={starting} fullWidth>
        {starting ? "Начинаем…" : `Начать выпуск: ${questionCount} ${questionWord(questionCount)}`}
      </Button>
    </Card>
  );
}
