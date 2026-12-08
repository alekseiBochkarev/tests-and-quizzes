import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ChangeEmailForm } from "@/components/account/ChangeEmailForm";
import { Alert } from "@/components/ui/Alert";
import { Card } from "@/components/ui/Card";
import { getCurrentUser } from "@/lib/auth/currentUser";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Смена почты",
  description: "Как сменить адрес почты и подтвердить новый адрес.",
};

export default async function ChangeEmailPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/account/email");
  if (user.isGuest) redirect("/account");

  return (
    <article className="mx-auto max-w-2xl space-y-6">
      <header className="space-y-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Смена почты</h1>
        <p className="text-lg text-ink-soft">
          Сейчас вы входите по адресу <span className="font-semibold text-ink">{user.email}</span>.
        </p>
      </header>

      <Alert variant="neutral" title="Почта меняется только после подтверждения">
        Мы отправим письмо на новый адрес, а на старый — предупреждение. Пока вы не откроете ссылку
        из письма, вход останется по прежней почте. После подтверждения на всех устройствах
        потребуется войти заново — уже с новым адресом.
      </Alert>

      <Card>
        <ChangeEmailForm />
      </Card>

      <p>
        <Link
          href="/account"
          className="text-lg font-semibold text-accent underline underline-offset-4"
        >
          Вернуться в «Мои результаты»
        </Link>
      </p>
    </article>
  );
}
