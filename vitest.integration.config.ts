import "dotenv/config";

import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Интеграционные тесты с реальной PostgreSQL (QA-01).
 *
 * Отдельный контур: `npm run test:integration`. Использует только
 * `DATABASE_URL_TEST` (quiz_test) и отказывается работать, если строка
 * указывает на dev-БД `quiz`. Тесты создают собственные данные с уникальными
 * идентификаторами и удаляют их после прогона, поэтому не зависят от сида и
 * не мешают e2e.
 */
const testDatabaseUrl = process.env.DATABASE_URL_TEST;

if (!testDatabaseUrl) {
  throw new Error(
    "Для интеграционных тестов задайте DATABASE_URL_TEST (quiz_test) в .env или окружении.",
  );
}

const databaseName = decodeURIComponent(new URL(testDatabaseUrl).pathname.replace(/^\//, ""));
if (databaseName === "quiz") {
  throw new Error(
    "DATABASE_URL_TEST указывает на dev-БД quiz. Интеграционные тесты запускаются только на quiz_test.",
  );
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/setup/global-setup.ts"],
    // Файлы и тесты идут последовательно: сценарии пишут в общую quiz_test
    // и проверяют агрегаты, которые читают все опубликованные вопросы.
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      APP_ENV: "test",
      DATABASE_URL: testDatabaseUrl,
      DATABASE_URL_TEST: testDatabaseUrl,
      AUTH_SECRET: process.env.AUTH_SECRET || "integration-test-secret-0123456789-abcdefghijklmnop",
      APP_URL: process.env.APP_URL || "http://localhost:3000",
      MAIL_TRANSPORT: "log",
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
