import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StartTraining } from "@/components/content/StartTraining";
import { TopicHeroArt, TopicMark } from "@/components/content/TopicArt";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { getCurrentUser } from "@/lib/auth/currentUser";
import { countDueQuestions } from "@/lib/attempts/service";
import { getTopicBySlug } from "@/lib/content/catalog";
import { getTopicQuizzes } from "@/lib/quizzes/service";
import { questionWord, topicLevelLabel } from "@/lib/ui/text";
import {
  isTopicHeroThemeKey,
  isTopicSerifThemeKey,
  isTopicStageThemeKey,
  resolveTopicTheme,
} from "@/lib/ui/topicThemes";
import { cn } from "@/lib/utils/cn";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const topic = await getTopicBySlug(slug, null);
  if (!topic) return { title: "Тема не найдена" };
  return {
    title: topic.title,
    description: topic.description ?? `Тренировка по теме «${topic.title}».`,
  };
}

export default async function TopicPage({ params }: PageProps) {
  const { slug } = await params;
  const user = await getCurrentUser();
  const topic = await getTopicBySlug(slug, user?.id ?? null);

  if (!topic) notFound();

  const reviewCount = user ? await countDueQuestions(user.id, topic.id) : 0;
  const quizzes = await getTopicQuizzes(topic.id);
  const progress = topic.progress;
  // Ключ берём из базы, а карта slug остаётся фолбэком для тем пилота.
  const theme = resolveTopicTheme(topic.slug, topic.themeKey);
  // Сцена — только у пяти тем уровня B; остальные её не рисуют вообще.
  const heroTheme = isTopicHeroThemeKey(theme) ? theme : null;
  // Фотографическая сцена уровня C (VIS-02) занимает первый экран целиком.
  const stageTheme = isTopicStageThemeKey(theme);
  const serifHeading = isTopicSerifThemeKey(theme);

  const headingClass = cn(
    "text-3xl font-bold tracking-tight sm:text-4xl",
    serifHeading && "font-serif",
  );

  const breadcrumbs = (
    <nav aria-label="Хлебные крошки" className="text-base text-muted">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link href="/tests" className="underline underline-offset-4 hover:text-accent">
            Тесты
          </Link>
        </li>
        <li aria-hidden="true">/</li>
        <li>{topic.category.title}</li>
      </ol>
    </nav>
  );

  return (
    <div
      className={cn("flex flex-col gap-8", stageTheme && "topic-page")}
      data-topic-theme={theme ?? undefined}
    >
      {/*
       * Подложка уровня C: картина стоит за всей страницей, а не только
       * в шапке. Слой фиксирован к окну, контент лежит поверх.
       */}
      {stageTheme ? <div className="topic-page-backdrop" aria-hidden="true" /> : null}
      {/*
       * У сцены VIS-02 крошки живут внутри шапки (см. `.topic-hero-crumbs`):
       * так страница начинается сразу под шапкой сайта, а не с полосы бумаги.
       * У остальных тем крошки остаются над содержимым.
       */}
      {stageTheme ? null : breadcrumbs}

      {heroTheme ? (
        <>
          <div className="topic-hero">
            {stageTheme ? <div className="topic-hero-crumbs">{breadcrumbs}</div> : null}
            <div className="topic-hero-copy space-y-3">
              <p className="flex items-center gap-2 text-base font-semibold tracking-[0.02em] text-accent normal-case">
                <TopicMark theme={heroTheme} className="h-8 w-8" />
                {topic.category.title}
              </p>
              <h1 className={headingClass}>{topic.title}</h1>
              {topic.description ? (
                <p className="max-w-prose text-xl text-ink-soft">{topic.description}</p>
              ) : null}
              <p className="text-base text-muted">
                {topic.questionCount} {questionWord(topic.questionCount)} с объяснениями после
                каждого ответа.
              </p>
            </div>
            <TopicHeroArt theme={heroTheme} />
          </div>
          <div className="topic-stripe" aria-hidden="true" />
        </>
      ) : (
        <div className="space-y-4">
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-base font-semibold tracking-[0.02em] text-accent normal-case">
              {theme ? <TopicMark theme={theme} className="h-8 w-8" /> : null}
              {topic.category.title}
            </p>
            <h1 className={headingClass}>{topic.title}</h1>
            {topic.description ? (
              <p className="max-w-prose text-xl text-ink-soft">{topic.description}</p>
            ) : null}
            <p className="text-base text-muted">
              {topic.questionCount} {questionWord(topic.questionCount)} с объяснениями после каждого
              ответа.
            </p>
          </div>
          {theme ? <div className="topic-stripe" aria-hidden="true" /> : null}
        </div>
      )}

      {progress && progress.seenQuestions > 0 ? (
        <div className="max-w-2xl space-y-3 rounded-card border border-line bg-surface p-5">
          <ProgressBar
            value={progress.progress}
            label={`Освоено ${Math.round(progress.progress)}%`}
            tone="success"
          />
          <p className="text-base text-ink-soft">
            {topicLevelLabel(progress.level)}: изучено {progress.seenQuestions} из{" "}
            {topic.questionCount}, освоено {progress.masteredQuestions}.
          </p>
          {progress.accuracy > 0 ? (
            <p className="text-base text-muted">
              Точность ответов в этой теме: {Math.round(progress.accuracy)}%.
            </p>
          ) : null}
        </div>
      ) : null}

      {quizzes.length > 0 ? (
        <section aria-labelledby="quizzes-title" className="max-w-3xl space-y-4">
          <div className={cn("space-y-2", stageTheme && "stage-note")}>
            <h2 id="quizzes-title" className="text-2xl font-bold">
              Готовые выпуски
            </h2>
            <p className="text-base text-ink-soft">
              Набор на 10–12 вопросов: удобно пройти за один раз и вернуться по постоянной ссылке.
            </p>
          </div>
          <div className="space-y-3">
            {quizzes.map((quiz) => (
              <Card key={quiz.id} className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="text-xl font-bold">{quiz.title}</h3>
                  <p className="text-base font-semibold text-muted">
                    {quiz.questionCount} {questionWord(quiz.questionCount)}
                  </p>
                </div>
                {quiz.description ? (
                  <p className="text-base text-ink-soft">{quiz.description}</p>
                ) : null}
                <Button href={`/tests/${topic.slug}/${quiz.slug}`} variant="secondary">
                  Открыть выпуск
                </Button>
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      <div className="max-w-3xl">
        {topic.trainingQuestionCount > 0 ? (
          <StartTraining
            topicId={topic.id}
            maxQuestions={topic.trainingQuestionCount}
            isRegistered={Boolean(user && !user.isGuest)}
            reviewCount={reviewCount}
          />
        ) : (
          <Card className="space-y-3">
            <h2 className="text-xl font-bold">Здесь только «Угадайте слово»</h2>
            <p className="text-base leading-relaxed text-ink-soft">
              В этой теме нет обычных вопросов с вариантами, поэтому тренировка не собирается.
              Проходите готовый выпуск — он открывается по ссылке выше.
            </p>
          </Card>
        )}
      </div>

      {theme === "magic" ? (
        <p className={cn("max-w-prose text-base text-muted", stageTheme && "stage-note")}>
          Тема по книгам Дж. К. Роулинг. Проект не связан с автором и правообладателями.
        </p>
      ) : null}
    </div>
  );
}
