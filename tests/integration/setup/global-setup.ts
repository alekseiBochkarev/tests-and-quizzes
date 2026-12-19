import "dotenv/config";

/**
 * Проверяет доступность тестовой БД и наличие применённых миграций до старта
 * интеграционных тестов. Без этого ошибка выглядела бы как десяток непонятных
 * падений Prisma внутри сценариев.
 */
export default async function globalSetup(): Promise<void> {
  const testUrl = process.env.DATABASE_URL_TEST;

  if (!testUrl) {
    throw new Error(
      "Для интеграционных тестов задайте DATABASE_URL_TEST (quiz_test) в .env или окружении.",
    );
  }

  const databaseName = decodeURIComponent(new URL(testUrl).pathname.replace(/^\//, ""));
  if (databaseName === "quiz") {
    throw new Error(
      "DATABASE_URL_TEST указывает на dev-БД quiz. Интеграционные тесты запускаются только на quiz_test.",
    );
  }

  const { Client } = await import("pg");
  const client = new Client({ connectionString: testUrl });

  try {
    await client.connect();
    await client.query('SELECT 1 FROM "User" LIMIT 0');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Не удалось подготовить тестовую БД ${databaseName} для интеграционных тестов: ${detail}. ` +
        "Поднимите PostgreSQL (npm run db:up) и примените миграции: npm run db:test:up && npm run db:test:deploy.",
    );
  } finally {
    await client.end();
  }
}
