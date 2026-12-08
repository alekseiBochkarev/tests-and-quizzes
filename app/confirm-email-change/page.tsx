import type { Metadata } from "next";
import Link from "next/link";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Подтверждение нового адреса",
  description: "Подтвердите новый адрес почты, чтобы завершить смену.",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function errorMessage(code: string | undefined): string | null {
  switch (code) {
    case "token_invalid":
      return "Ссылка недействительна или уже использована. Запросите смену почты ещё раз в настройках аккаунта.";
    case "token_expired":
      return "Срок действия ссылки истёк. Запросите новое письмо — это займёт меньше минуты.";
    case "email_taken":
      return "Этот адрес уже заняли, пока письмо шло. Укажите другой адрес в настройках аккаунта.";
    default:
      return null;
  }
}

export default async function ConfirmEmailChangePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const token = first(params.token)?.trim() ?? "";
  const error = errorMessage(first(params.error));

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="space-y-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Подтверждение нового адреса
        </h1>
        <p className="text-lg text-ink-soft">
          Подтвердите новый адрес почты. До этого шага вход остаётся по прежней почте.
        </p>
      </div>

      {error ? (
        <Alert variant="error" title="Ссылка не сработала">
          {error}
        </Alert>
      ) : null}

      {token ? (
        <Card>
          <p className="text-base text-ink-soft">
            Нажмите кнопку ниже. Страница не меняет почту сама по себе — это защищает ссылку от
            случайного открытия почтовой программой.
          </p>
          <form action="/api/v1/auth/confirm-email-change" method="post" className="mt-5">
            <input type="hidden" name="token" value={token} />
            <Button type="submit" fullWidth>
              Подтвердить новый адрес
            </Button>
          </form>
          <p className="mt-4 text-base text-muted">
            После подтверждения на всех устройствах потребуется войти заново.
          </p>
        </Card>
      ) : (
        <Card>
          <p className="text-base text-ink-soft">
            В ссылке нет токена. Откройте письмо ещё раз или запросите новое в настройках аккаунта.
          </p>
          <p className="mt-4">
            <Link href="/account/email" className="text-lg font-semibold text-accent underline">
              Перейти к смене почты
            </Link>
          </p>
        </Card>
      )}
    </div>
  );
}
