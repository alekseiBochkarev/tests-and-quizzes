"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import { PasswordField } from "@/components/auth/PasswordField";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";

type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    details?: { fields?: Record<string, string> };
  };
};

/**
 * Запрос смены почты (ACC-02).
 *
 * Форма ничего не меняет сразу: после пароля на новый адрес уходит письмо,
 * а на старый — предупреждение. Это защищает от захвата аккаунта, если
 * кто-то получил доступ к открытой сессии.
 */
export function ChangeEmailForm() {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const form = event.currentTarget;
    const data = new FormData(form);
    const newEmail = String(data.get("newEmail") ?? "").trim();
    const password = String(data.get("password") ?? "");

    setFields({});
    setFormError(null);
    setSentTo(null);

    const nextFields: Record<string, string> = {};
    if (!newEmail) {
      nextFields.newEmail = "Введите новый адрес почты.";
    }
    if (!password) {
      nextFields.password = "Введите текущий пароль.";
    }
    if (Object.keys(nextFields).length > 0) {
      setFields(nextFields);
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch("/api/v1/auth/change-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newEmail, password }),
      });

      if (response.status === 202) {
        form.reset();
        setSentTo(newEmail);
        return;
      }

      let payload: ApiErrorBody = {};
      try {
        payload = (await response.json()) as ApiErrorBody;
      } catch {
        // Ниже покажем общий текст.
      }

      if (payload.error?.code === "unauthorized") {
        setFormError("Сессия истекла. Войдите снова и повторите смену почты.");
        return;
      }

      setFields(payload.error?.details?.fields ?? {});
      setFormError(payload.error?.message ?? "Не удалось отправить письмо. Попробуйте ещё раз.");
    } catch {
      setFormError("Нет связи с сайтом. Проверьте интернет и попробуйте снова.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="space-y-6" onSubmit={handleSubmit} noValidate>
      {sentTo ? (
        <Alert variant="success" title="Проверьте новую почту">
          Мы отправили письмо на {sentTo}. Откройте ссылку из него, чтобы подтвердить новый адрес.
          Прежний адрес будет работать, пока вы не подтвердите новый. На старую почту мы тоже
          отправили предупреждение.
        </Alert>
      ) : null}

      {formError ? (
        <Alert variant="error" title="Почта не изменена">
          {formError}
        </Alert>
      ) : null}

      <Field
        id="change-email-new"
        name="newEmail"
        type="email"
        label="Новый адрес почты"
        autoComplete="email"
        inputMode="email"
        hint="На этот адрес придёт письмо со ссылкой. Проверьте его перед отправкой."
        error={fields.newEmail}
        required
      />

      <PasswordField
        id="change-email-password"
        name="password"
        label="Текущий пароль"
        autoComplete="current-password"
        hint="Пароль нужен, чтобы почту не сменил кто-то другой с вашего устройства."
        error={fields.password}
        required
      />

      <Button type="submit" fullWidth disabled={submitting}>
        {submitting ? "Отправляем письмо…" : "Отправить письмо на новый адрес"}
      </Button>
    </form>
  );
}
