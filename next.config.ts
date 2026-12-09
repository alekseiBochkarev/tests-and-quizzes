import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Standalone-сборка для Docker-образа staging (OPS-01): server.js и только
  // нужные node_modules. Локальные `next dev` и `next start` не меняются.
  output: "standalone",
  // В каталоге пользователя выше есть посторонний package-lock.json;
  // фиксируем корень Turbopack, чтобы сборка не предупреждала о нём.
  // Не создаём автоматически AGENTS.md/CLAUDE.md: служебные файлы
  // инструментов не являются частью продукта.
  agentRules: false,
  turbopack: {
    root: process.cwd(),
  },
  async rewrites() {
    return [
      // Next.js не роутит папки с префиксом "_" (private folders), поэтому
      // реальный роут живёт в app/dev/mailbox, а публичный URL — /_dev/mailbox.
      // Страница сама отдаёт 404 при APP_ENV=production.
      { source: "/_dev/mailbox", destination: "/dev/mailbox" },
    ];
  },
  async redirects() {
    return [
      // Старая страница выбора интересов: ручного выбора больше нет (LRN-04).
      { source: "/interests", destination: "/my-topics", permanent: false },
    ];
  },
};

export default nextConfig;
