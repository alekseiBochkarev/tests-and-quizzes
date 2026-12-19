/**
 * Очистка устаревших гостевых записей (GST-03).
 *
 * Гость — строка User с isGuest=true и синтетической почтой. Если человек так
 * и не зарегистрировался и не возвращался дольше N дней, запись и её попытки,
 * прогресс и статистика больше не нужны. Скрипт удаляет только гостей без
 * попыток за последние N дней (и с updatedAt старше порога); обычных
 * пользователей и обезличенные удалённые аккаунты не трогает.
 *
 * Запуск:
 *   npm run guests:cleanup                # удалить гостей без активности > 30 дней
 *   npm run guests:cleanup -- --dry-run   # только посчитать
 *   npm run guests:cleanup -- --days 14   # другой порог
 *
 * В production запускается по cron (см. docs/ops/production.md).
 * Персональные данные не печатаются: только количество записей и порог даты.
 */
import "dotenv/config";

import { Client } from "pg";

function usage() {
  console.log(`Очистка устаревших гостей.

Использование:
  node scripts/cleanup-guests.mjs [--days N] [--dry-run]

  --days N    сколько дней без активности считать устаревшими (по умолчанию 30)
  --dry-run   показать, сколько гостей будет удалено, ничего не удаляя
  --help      эта справка`);
}

const args = process.argv.slice(2);

if (args.includes("--help") || args.includes("-h")) {
  usage();
  process.exit(0);
}

const dryRun = args.includes("--dry-run");

let days = 30;
const daysIndex = args.indexOf("--days");
if (daysIndex !== -1) {
  const raw = args[daysIndex + 1];
  if (!raw || !/^[1-9][0-9]*$/.test(raw)) {
    console.error("Параметр --days требует целое число больше нуля.");
    process.exit(1);
  }
  days = Number(raw);
}

const known = new Set(["--dry-run", "--days", String(days), "--help", "-h"]);
const unknown = args.filter((arg) => !known.has(arg));
if (unknown.length > 0) {
  console.error(`Неизвестные аргументы: ${unknown.join(", ")}`);
  usage();
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL не задан. Проверьте окружение (см. .env.example).");
  process.exit(1);
}

const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const client = new Client({ connectionString: databaseUrl });

try {
  await client.connect();

  const inactiveWhere = `
    u."isGuest" = true
    AND u."updatedAt" < $1
    AND NOT EXISTS (
      SELECT 1 FROM "Attempt" a
      WHERE a."userId" = u.id AND a."startedAt" >= $1
    )
  `;

  if (dryRun) {
    const result = await client.query(
      `SELECT COUNT(*)::int AS count FROM "User" u WHERE ${inactiveWhere}`,
      [cutoff],
    );
    console.log(
      `Будет удалено устаревших гостей: ${result.rows[0].count} (без активности с ${cutoff.toISOString()}).`,
    );
  } else {
    const result = await client.query(
      `DELETE FROM "User" u WHERE ${inactiveWhere} RETURNING u.id`,
      [cutoff],
    );
    console.log(
      `Удалено устаревших гостей: ${result.rowCount} (без активности с ${cutoff.toISOString()}).`,
    );
  }
} catch (error) {
  // Ошибка подключения Node приходит как AggregateError с пустым message:
  // код и вложенные причины делают диагностику понятнее.
  const details = [];
  if (error instanceof Error) {
    if (error.message) details.push(error.message);
    if (typeof error.code === "string") details.push(error.code);
    if (Array.isArray(error.errors)) {
      for (const inner of error.errors) {
        if (inner instanceof Error && inner.message) details.push(inner.message);
        else if (typeof inner?.code === "string") details.push(inner.code);
      }
    }
  }
  const message = details.length > 0 ? details.join("; ") : String(error);
  console.error(`Не удалось очистить гостей: ${message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
