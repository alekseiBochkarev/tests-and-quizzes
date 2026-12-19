/**
 * Первичное наполнение staging-БД (OPS-01).
 *
 * Запуск в контейнере:
 *   docker compose --env-file .env.staging -f docker-compose.staging.yml \
 *     run --rm content
 *
 * Порядок шагов повторяет локальную подготовку:
 *   1. `db:seed` — разделы каталога и демо-контент тем, которых нет в партиях;
 *   2. `db:import` — восемь готовых партий по 60 вопросов (и «Гарри Поттер»
 *      с флагом `--include-hp`), полная синхронизация темы;
 *   3. `db:releases` — реальные выпуски по 12 вопросов из партий.
 *
 * Все три шага идемпотентны: повторный запуск не создаёт дубликатов
 * и не перезаписывает выпуски, по которым уже есть попытки.
 *
 * «Гарри Поттер» по умолчанию не заливается: тема под внешним юридическим
 * условием (docs/tasks/14-harry-potter-content.md §6). После подтверждения
 * прав запустите с флагом `--include-hp`.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const BATCH_FILES = [
  "cinema-01.json",
  "music-01.json",
  "history-01.json",
  "literature-01.json",
  "geography-01.json",
  "animals-01.json",
  "cooking-01.json",
  "nostalgia-01.json",
];

const HP_BATCH = "harry-potter-01.json";

const argv = process.argv.slice(2);
// В контейнере удобнее переменная: аргументы после имени сервиса в
// `docker compose run` заменяют команду целиком.
const includeHp = argv.includes("--include-hp") || process.env.INCLUDE_HP === "1";
const help = argv.includes("--help") || argv.includes("-h");
const unknown = argv.filter((arg) => arg !== "--include-hp" && arg !== "--help" && arg !== "-h");

function printUsage() {
  console.log(`Наполнение staging-БД контентом.

Использование:
  node scripts/bootstrap-content.mjs [--include-hp]

  --include-hp  залить и собрать выпуски «Гарри Поттер» (нужно юридическое
                подтверждение прав по франшизе). В контейнере вместо флага:
                docker compose ... run --rm -e INCLUDE_HP=1 content
  --help        эта справка`);
}

if (help) {
  printUsage();
  process.exit(0);
}

if (unknown.length > 0) {
  console.error(`Неизвестные аргументы: ${unknown.join(", ")}`);
  printUsage();
  process.exit(1);
}

/**
 * Запускает шаг и завершает процесс при ошибке: контентная задача не должна
 * продолжать работу после неудачного импорта.
 */
function run(scriptPath, args, label) {
  console.log(`\n== ${label} ==`);

  const result = spawnSync(process.execPath, args, {
    cwd: process.cwd(),
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    console.error(`Не удалось запустить ${scriptPath}: ${result.error.message}`);
    process.exit(1);
  }

  if (result.status !== 0) {
    console.error(`Шаг «${label}» завершился с кодом ${result.status}.`);
    process.exit(result.status ?? 1);
  }
}

// Сначала проверяем все файлы: незачем наполовину наполнять базу, если
// одной партии не хватает.
const batches = includeHp ? [...BATCH_FILES, HP_BATCH] : BATCH_FILES;

for (const file of batches) {
  const fullPath = path.join("content", "batches", file);
  if (!existsSync(fullPath)) {
    console.error(`Нет файла партии: ${fullPath}`);
    process.exit(1);
  }
}

run("scripts/seed.mjs", ["scripts/seed.mjs"], "Разделы каталога и демо-контент");

for (const file of batches) {
  const fullPath = path.join("content", "batches", file);

  run(
    "scripts/import-questions.mjs",
    [
      "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
      "scripts/import-questions.mjs",
      "--file",
      fullPath,
      "--create-topics",
      "--prune-missing",
      "--strict",
    ],
    `Импорт ${file}`,
  );
}

const releaseArgs = [
  "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
  "scripts/build-releases.mjs",
];
if (includeHp) releaseArgs.push("--include-hp");

run("scripts/build-releases.mjs", releaseArgs, "Сборка реальных выпусков");

console.log("\nКонтент готов.");
