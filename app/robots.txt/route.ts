import { env } from "@/lib/env";

/**
 * robots.txt для публичного сайта (OPS-02).
 *
 * Закрываем от индексации только личные и служебные разделы: страницы попыток,
 * аккаунта, админки, API, шаринга и dev-ящика. Staging закрыт от поисковиков
 * отдельно — заголовком `X-Robots-Tag` в Caddyfile, а не этим файлом.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  const siteUrl = env.APP_URL.replace(/\/$/, "");

  const body = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /account",
    "Disallow: /attempts/",
    "Disallow: /admin",
    "Disallow: /api/",
    "Disallow: /share/",
    "Disallow: /_dev/",
    "",
    `Sitemap: ${siteUrl}/sitemap.xml`,
    "",
  ].join("\n");

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
