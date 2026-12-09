import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PersonalizationControls } from "@/components/topics/PersonalizationControls";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { getTopicAffinitySummary } from "@/lib/topics/personalization";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Мои темы",
  description: "Темы, которые мы заметили по вашим занятиям. Выбирать их вручную не нужно.",
};

export default async function MyTopicsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/my-topics");

  const summary = await getTopicAffinitySummary(user.id);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Мои темы</h1>
        <p className="max-w-2xl text-lg text-ink-soft">
          Мы сами замечаем, какие темы вам ближе: выбирать ничего не нужно, достаточно проходить
          тесты. Все темы каталога остаются доступны.
        </p>
      </div>

      {!summary.enabled ? (
        <Alert variant="neutral" title="Подбор выключен">
          Рекомендации показываются в нейтральном порядке. Включить подбор можно ниже — наблюдения
          за это время не потеряются.
        </Alert>
      ) : null}

      {summary.topics.length === 0 ? (
        <Alert variant="neutral" title="Пока наблюдений мало">
          Пройдите несколько тестов — и здесь появятся темы, которые вам ближе. Мы не делаем выводов
          по одному случайному открытию.
        </Alert>
      ) : (
        <section aria-labelledby="topics-title" className="space-y-4">
          <h2 id="topics-title" className="text-2xl font-bold">
            Что мы заметили
          </h2>
          <div className="grid gap-4">
            {summary.topics.map((topic) => (
              <Card key={topic.topicId} className="space-y-3">
                <div className="space-y-1">
                  <p className="text-base font-semibold tracking-[0.02em] text-accent normal-case">
                    {topic.categoryTitle}
                  </p>
                  <h3 className="text-xl font-bold leading-snug">{topic.title}</h3>
                  <p className="text-base text-ink-soft">{topic.reason}</p>
                </div>
                <Button href={`/tests/${topic.slug}`} variant="secondary">
                  Пройти тест
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      <PersonalizationControls enabled={summary.enabled} />

      <p className="text-base text-muted">
        Эти наблюдения видит только вы. Мы не показываем их другим людям и не строим рейтинги.
      </p>
    </div>
  );
}
