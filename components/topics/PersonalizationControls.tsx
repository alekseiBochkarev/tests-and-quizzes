"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

/**
 * Управление вычисленными темами (LRN-04): подбор можно отключить,
 * наблюдения — сбросить. Ничего не выбирается вручную.
 */
export function PersonalizationControls({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [isEnabled, setIsEnabled] = useState(enabled);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  async function run(request: () => Promise<Response>, fallback: string): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      const response = await request();
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(payload?.error?.message ?? fallback);
      }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback);
      return false;
    } finally {
      setPending(false);
    }
  }

  async function toggle() {
    const next = !isEnabled;
    setIsEnabled(next);
    setResetDone(false);

    const ok = await run(
      () =>
        fetch("/api/v1/me/topics", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: next }),
        }),
      "Не удалось сохранить настройку.",
    );

    if (!ok) {
      setIsEnabled(!next);
      return;
    }
    router.refresh();
  }

  async function reset() {
    const ok = await run(
      () => fetch("/api/v1/me/topics", { method: "DELETE" }),
      "Не удалось сбросить наблюдения.",
    );

    setConfirmReset(false);
    setResetDone(ok);
    if (ok) router.refresh();
  }

  return (
    <Card className="space-y-5">
      <div className="space-y-2">
        <h2 className="text-2xl font-bold">Подбор тем</h2>
        <p className="text-base text-ink-soft">
          Мы замечаем темы по вашим занятиям. Если подбор не нужен, его можно выключить — тесты
          останутся доступны все.
        </p>
      </div>

      <label className="flex min-h-14 cursor-pointer items-start gap-3 rounded-control border-2 border-line-strong bg-surface px-4 py-3">
        <input
          type="checkbox"
          className="mt-1 h-6 w-6 shrink-0 accent-[var(--color-accent)]"
          checked={isEnabled}
          disabled={pending}
          onChange={() => void toggle()}
        />
        <span className="space-y-1">
          <span className="block text-lg font-semibold text-ink">
            Подбирать темы по моим занятиям
          </span>
          <span className="block text-base text-ink-soft">
            Если выключить, рекомендации станут нейтральными. Наблюдения при этом сохранятся.
          </span>
        </span>
      </label>

      <div className="space-y-3 rounded-control border-2 border-line bg-page p-4">
        <p className="text-base font-semibold text-ink">Сбросить наблюдения</p>
        <p className="text-base text-ink-soft">
          Мы забудем, какие темы вы чаще выбирали. Пройденные тесты, баллы и результаты останутся на
          месте.
        </p>

        {confirmReset ? (
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => void reset()} disabled={pending}>
              {pending ? "Сбрасываем…" : "Да, сбросить"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmReset(false)}
              disabled={pending}
            >
              Отмена
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setConfirmReset(true)}
            disabled={pending}
          >
            Сбросить наблюдения
          </Button>
        )}
      </div>

      {resetDone ? (
        <Alert variant="success" title="Наблюдения сброшены">
          Новые темы появятся здесь, когда вы пройдёте несколько тестов.
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="error" title="Не сохранилось">
          {error}
        </Alert>
      ) : null}
    </Card>
  );
}
