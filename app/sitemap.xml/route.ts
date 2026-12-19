import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { ContentStatus } from "@/lib/generated/prisma/enums";
import { isPlayableQuizSize, playableQuizQuestionIds } from "@/lib/quizzes/rules";

/**
 * sitemap.xml для публичного сайта (OPS-02).
 *
 * Отдаём статические страницы, опубликованные темы с вопросами и готовые
 * выпуски. Личные страницы (попытки, аккаунт, админка, шаринг) в карту не
 * попадают. Маршрут динамический: адрес сайта и содержимое читаются на запросе,
 * а не на этапе сборки образа.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

type SitemapEntry = {
  path: string;
  lastModified?: Date;
  changeFrequency?: "daily" | "weekly" | "monthly";
  priority?: string;
};

export async function GET() {
  const siteUrl = env.APP_URL.replace(/\/$/, "");

  let topics: Array<{ slug: string; updatedAt: Date }> = [];
  let quizzes: Array<{ slug: string; updatedAt: Date; topic: { slug: string } }> = [];

  try {
    const [topicRows, quizRows] = await Promise.all([
      prisma.topic.findMany({
        where: {
          status: ContentStatus.PUBLISHED,
          questions: { some: { status: ContentStatus.PUBLISHED } },
        },
        select: { slug: true, updatedAt: true },
        orderBy: { order: "asc" },
      }),
      prisma.quiz.findMany({
        where: {
          status: ContentStatus.PUBLISHED,
          topic: { status: ContentStatus.PUBLISHED },
        },
        select: {
          slug: true,
          updatedAt: true,
          topicId: true,
          topic: { select: { slug: true } },
          questions: {
            orderBy: { order: "asc" },
            select: {
              order: true,
              question: { select: { id: true, topicId: true, status: true } },
            },
          },
        },
      }),
    ]);

    topics = topicRows;
    // В карту попадают только выпуски, которые реально можно пройти:
    // после архивации вопроса страница выпуска отдаёт 404.
    quizzes = quizRows
      .filter((quiz) =>
        isPlayableQuizSize(playableQuizQuestionIds(quiz.questions, quiz.topicId).length),
      )
      .map((quiz) => ({ slug: quiz.slug, updatedAt: quiz.updatedAt, topic: quiz.topic }));
  } catch {
    // Если база временно недоступна, отдаём хотя бы статические страницы.
  }

  const entries: SitemapEntry[] = [
    { path: "/", changeFrequency: "daily", priority: "1.0" },
    { path: "/tests", changeFrequency: "daily", priority: "0.9" },
    { path: "/legal/terms", changeFrequency: "monthly", priority: "0.2" },
    { path: "/legal/privacy", changeFrequency: "monthly", priority: "0.2" },
    { path: "/legal/cookies", changeFrequency: "monthly", priority: "0.2" },
    ...topics.map((topic) => ({
      path: `/tests/${topic.slug}`,
      lastModified: topic.updatedAt,
      changeFrequency: "weekly" as const,
      priority: "0.8",
    })),
    ...quizzes.map((quiz) => ({
      path: `/tests/${quiz.topic.slug}/${quiz.slug}`,
      lastModified: quiz.updatedAt,
      changeFrequency: "weekly" as const,
      priority: "0.7",
    })),
  ];

  const urls = entries
    .map((entry) => {
      const lines = [`  <url>`, `    <loc>${escapeXml(`${siteUrl}${entry.path}`)}</loc>`];
      if (entry.lastModified) {
        lines.push(`    <lastmod>${entry.lastModified.toISOString()}</lastmod>`);
      }
      if (entry.changeFrequency) {
        lines.push(`    <changefreq>${entry.changeFrequency}</changefreq>`);
      }
      if (entry.priority) {
        lines.push(`    <priority>${entry.priority}</priority>`);
      }
      lines.push(`  </url>`);
      return lines.join("\n");
    })
    .join("\n");

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    "</urlset>",
    "",
  ].join("\n");

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
