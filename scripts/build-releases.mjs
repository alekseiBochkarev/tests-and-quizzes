/**
 * Сборка реальных выпусков из партий `content/batches` (LRN-01).
 *
 * Запуск:
 *   npm run db:releases -- --dry-run
 *   npm run db:releases
 *
 * Что делает:
 * - читает все партии, проверяет их через `planImport` (тот же разбор, что и
 *   импорт, поэтому `contentHash` совпадает с БД);
 * - для каждой темы делит опубликованные вопросы на 3 выпуска по 10–12 штук
 *   (`buildReleaseIndexes`);
 * - переиспользует демо-выпуск `release-1`, если он есть, и создаёт
 *   `release-2`/`release-3`;
 * - не переписывает состав выпуска, по которому уже есть попытки.
 *
 * Идемпотентность: выпуск ищется по `(topicId, slug)`, связи `QuizQuestion`
 * пересобираются только при изменении состава. Повторный запуск ничего не
 * дублирует.
 *
 * «Гарри Поттер» по умолчанию пропускается: права по франшизе ещё не
 * подтверждены. После подтверждения — `--include-hp`.
 */
import "dotenv/config";

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "pg";

import { parseTopicMap, planImport } from "../lib/content/import.ts";
import {
  QUIZ_MIN_QUESTIONS,
  RELEASES_PER_TOPIC,
  buildReleaseIndexes,
} from "../lib/quizzes/releasePlan.ts";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const BATCHES_DIR = path.join(rootDir, "content", "batches");
const TOPIC_MAP = path.join(scriptDir, "import", "topic-map.json");

const RELEASE_TITLES = ["основной выпуск", "второй выпуск", "третий выпуск"];

/** Темы, которые собираем только после внешнего юридического подтверждения. */
const LEGAL_HOLD_TOPICS = new Set(["harry-potter"]);

const now = new Date();

function printUsage() {
  console.log(`Сборка реальных выпусков из content/batches.

Использование:
  npm run db:releases -- [опции]

Опции:
  --dry-run      показать план без записи в БД
  --include-hp   включить «Гарри Поттера» (нужно подтверждение прав)
  --help         эта справка`);
}

function parseArgs(argv) {
  const args = { dryRun: false, includeHp: false, help: false };

  for (const arg of argv) {
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--include-hp") args.includeHp = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
    else throw new Error(`Неизвестная опция: ${arg}`);
  }

  return args;
}

async function loadJson(filePath, label) {
  const raw = await readFile(filePath, "utf8");
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${label}: некорректный JSON (${filePath}): ${error.message}`);
  }
}

function releaseSlug(releaseNumber) {
  return `release-${releaseNumber}`;
}

function releaseTitle(topicTitle, releaseNumber) {
  const suffix = RELEASE_TITLES[releaseNumber - 1] ?? `выпуск ${releaseNumber}`;
  return `${topicTitle}: ${suffix}`;
}

function releaseDescription(topicTitle, questionCount) {
  return `Набор из ${questionCount} вопросов по теме «${topicTitle}».`;
}

/**
 * Собирает кандидатов темы в порядке партии: только опубликованные реальные
 * вопросы, которые уже лежат в БД.
 */
function collectCandidates(items, hashesByHash) {
  const candidates = [];
  const missing = [];

  for (const item of items) {
    if (item.status !== "PUBLISHED") continue;

    const questionId = hashesByHash.get(item.contentHash);
    if (!questionId) {
      missing.push(item.index);
      continue;
    }
    candidates.push(questionId);
  }

  return { candidates, missing };
}

async function loadExistingQuiz(client, topicId, slug) {
  const result = await client.query(
    `SELECT q.id, q.title, q.description, q."isDemo", q.status,
            (SELECT count(*)::int FROM "Attempt" a WHERE a."quizId" = q.id) AS attempts
       FROM "Quiz" q
      WHERE q."topicId" = $1 AND q.slug = $2`,
    [topicId, slug],
  );
  return result.rows[0] ?? null;
}

async function loadQuestionIds(client, quizId) {
  const result = await client.query(
    `SELECT "questionId" FROM "QuizQuestion" WHERE "quizId" = $1 ORDER BY "order"`,
    [quizId],
  );
  return result.rows.map((row) => row.questionId);
}

function sameIds(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/**
 * Приводит один выпуск к плану. Возвращает исход для отчёта:
 * created | updated | unchanged | demo-converted | skipped.
 */
async function applyRelease(client, options, plan) {
  const { topicId, topicSlug, releaseNumber, questionIds, topicTitle } = plan;
  const { dryRun } = options;
  const slug = releaseSlug(releaseNumber);
  const title = releaseTitle(topicTitle, releaseNumber);
  const description = releaseDescription(topicTitle, questionIds.length);

  const existing = await loadExistingQuiz(client, topicId, slug);

  if (existing && existing.attempts > 0) {
    return {
      outcome: "skipped",
      slug,
      questionCount: questionIds.length,
      reason: `у выпуска ${existing.attempts} попыт.; состав не перезаписываем`,
    };
  }

  if (!existing) {
    const quizId = `release-quiz-${topicSlug}-${releaseNumber}`;

    if (!dryRun) {
      await client.query(
        `INSERT INTO "Quiz"
           (id, "topicId", slug, title, description, status, "isDemo", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 'PUBLISHED', false, $6, $6)`,
        [quizId, topicId, slug, title, description, now],
      );
      await replaceLinks(client, quizId, topicSlug, releaseNumber, questionIds);
    }

    return { outcome: "created", slug, questionCount: questionIds.length };
  }

  const metaChanged =
    existing.title !== title || existing.description !== description || existing.isDemo === true;
  const currentIds = existing.isDemo === true ? [] : await loadQuestionIds(client, existing.id);
  const linksChanged = !sameIds(currentIds, questionIds);

  if (!metaChanged && !linksChanged) {
    return { outcome: "unchanged", slug, questionCount: questionIds.length };
  }

  if (!dryRun) {
    await client.query(
      `UPDATE "Quiz"
          SET title = $2, description = $3, "isDemo" = false, "updatedAt" = $4
        WHERE id = $1`,
      [existing.id, title, description, now],
    );

    if (linksChanged) {
      await replaceLinks(client, existing.id, topicSlug, releaseNumber, questionIds);
    }
  }

  return {
    outcome: existing.isDemo ? "demo-converted" : "updated",
    slug,
    questionCount: questionIds.length,
  };
}

async function replaceLinks(client, quizId, topicSlug, releaseNumber, questionIds) {
  await client.query(`DELETE FROM "QuizQuestion" WHERE "quizId" = $1`, [quizId]);

  for (const [order, questionId] of questionIds.entries()) {
    await client.query(
      `INSERT INTO "QuizQuestion" (id, "quizId", "questionId", "order")
       VALUES ($1, $2, $3, $4)`,
      [`release-qq-${topicSlug}-${releaseNumber}-${order + 1}`, quizId, questionId, order],
    );
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return 0;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL не задан. Проверьте .env или переменные окружения.");
  }

  const mapValue = await loadJson(TOPIC_MAP, "Маппинг тем");
  const { map, issues: mapIssues } = parseTopicMap(mapValue);
  if (mapIssues.length > 0) {
    for (const item of mapIssues) console.error(`Ошибка: ${item.message}`);
    return 1;
  }

  const batchFiles = (await readdir(BATCHES_DIR)).filter((file) => file.endsWith(".json")).sort();

  const client = new Client({ connectionString });
  await client.connect();

  const totals = {
    topics: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    demoConverted: 0,
    skipped: 0,
    questions: 0,
  };
  const warnings = [];
  const lines = [];
  let hasErrors = false;

  try {
    if (!args.dryRun) await client.query("BEGIN");

    for (const file of batchFiles) {
      const filePath = path.join(BATCHES_DIR, file);
      const fileValue = await loadJson(filePath, `Партия ${file}`);
      const plan = planImport(fileValue, map);
      const fileErrors = plan.issues.filter((item) => item.severity === "error");
      if (fileErrors.length > 0) {
        hasErrors = true;
        for (const item of fileErrors) {
          warnings.push(`${file}: ошибка разбора — ${item.message}`);
        }
        continue;
      }

      const topicSlugs = [...new Set(plan.items.map((item) => item.topicSlug))];
      for (const topicSlug of topicSlugs) {
        const topicResult = await client.query(
          `SELECT id, title FROM "Topic" WHERE slug = $1 AND status = 'PUBLISHED'`,
          [topicSlug],
        );
        const topic = topicResult.rows[0];
        if (!topic) {
          warnings.push(`${file}: тема «${topicSlug}» не найдена в БД — пропуск.`);
          continue;
        }

        if (LEGAL_HOLD_TOPICS.has(topicSlug) && !args.includeHp) {
          lines.push(
            `${topicSlug} — ${topic.title}: пропущен, права по франшизе не подтверждены (--include-hp).`,
          );
          continue;
        }

        const hashResult = await client.query(
          `SELECT id, "contentHash"
             FROM "Question"
            WHERE "topicId" = $1
              AND "isDemo" = false
              AND status = 'PUBLISHED'
              AND "contentHash" IS NOT NULL`,
          [topic.id],
        );
        const hashesByHash = new Map();
        for (const row of hashResult.rows) {
          if (!hashesByHash.has(row.contentHash)) hashesByHash.set(row.contentHash, row.id);
        }

        const items = plan.items.filter((item) => item.topicSlug === topicSlug);
        const { candidates, missing } = collectCandidates(items, hashesByHash);

        if (missing.length > 0) {
          warnings.push(
            `${topicSlug}: ${missing.length} вопросов партии не найдены среди опубликованных реальных (номера: ${missing
              .slice(0, 5)
              .join(", ")}${missing.length > 5 ? "…" : ""}). Запустите db:import.`,
          );
        }

        if (candidates.length < QUIZ_MIN_QUESTIONS) {
          warnings.push(
            `${topicSlug}: доступно ${candidates.length} вопросов, нужно минимум ${QUIZ_MIN_QUESTIONS} — выпуски не собраны.`,
          );
          continue;
        }

        const releases = buildReleaseIndexes(candidates.length);
        totals.topics += 1;
        lines.push(`${topicSlug} — ${topic.title}`);

        for (const [releaseIndex, indexes] of releases.entries()) {
          const releaseNumber = releaseIndex + 1;
          const questionIds = indexes
            .map((index) => candidates[index])
            .filter((id) => id !== undefined);

          const result = await applyRelease(client, args, {
            topicId: topic.id,
            topicSlug,
            releaseNumber,
            questionIds,
            topicTitle: topic.title,
          });

          if (result.outcome === "created") totals.created += 1;
          else if (result.outcome === "updated") totals.updated += 1;
          else if (result.outcome === "unchanged") totals.unchanged += 1;
          else if (result.outcome === "demo-converted") totals.demoConverted += 1;
          else totals.skipped += 1;

          if (result.outcome !== "skipped") totals.questions += questionIds.length;

          const labels = {
            created: "создан",
            updated: "пересобран",
            unchanged: "без изменений",
            "demo-converted": "демо → реальный",
            skipped: "пропущен",
          };
          const details = result.reason ? ` (${result.reason})` : "";
          lines.push(
            `  ${result.slug}: ${result.questionCount} вопросов — ${labels[result.outcome]}${details}`,
          );
        }

        if (releases.length < RELEASES_PER_TOPIC) {
          warnings.push(
            `${topicSlug}: собрано ${releases.length} из ${RELEASES_PER_TOPIC} выпусков, остальные вопросы — в тренировку.`,
          );
        }
      }
    }

    if (!args.dryRun) await client.query("COMMIT");
  } catch (error) {
    if (!args.dryRun) await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }

  console.log(args.dryRun ? "План сборки выпусков (dry-run)." : "Сборка выпусков завершена.");
  for (const line of lines) console.log(line);

  if (warnings.length > 0) {
    console.log("\nПредупреждения:");
    for (const warning of warnings) console.log(`- ${warning}`);
  }

  console.log(
    `\nИтого: тем ${totals.topics}, создано ${totals.created}, пересобрано ${totals.updated}, ` +
      `демо → реальный ${totals.demoConverted}, без изменений ${totals.unchanged}, ` +
      `пропущено ${totals.skipped}, вопросов в выпусках ${totals.questions}.`,
  );

  return hasErrors ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`Сборка выпусков не выполнена: ${error.message}`);
    process.exitCode = 1;
  });
