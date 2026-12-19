/**
 * Smoke-сценарий production-стенда (OPS-02).
 *
 * В отличие от staging-смоука не регистрирует пользователя и не читает почту:
 * на бою письма уходят реальным людям через SMTP, а не в Mailpit. Сценарий
 * проходит гостевой путь, который проверяет всё главное без создания аккаунта:
 * health → главная и каталог → robots/sitemap → OG-карточка → тема → гостевая
 * тренировка на 10 вопросов → серверная проверка → результат.
 *
 * Запуск на сервере из контейнера tools:
 *   docker compose --env-file .env.production -f docker-compose.prod.yml run --rm --no-deps \
 *     --entrypoint node content scripts/smoke-production.mjs --url https://your-domain.ru
 *
 * Или с машины, у которой есть доступ к сайту:
 *   npm run smoke:prod -- --url https://your-domain.ru
 *
 * Коды возврата: 0 — все шаги прошли, 1 — первый неудачный шаг.
 */

const TIMEOUT_MS = 20_000;

const argv = process.argv.slice(2);

function argValue(name) {
  const index = argv.indexOf(name);
  return index === -1 ? null : (argv[index + 1] ?? null);
}

function hasFlag(name) {
  return argv.includes(name);
}

function printUsage() {
  console.log(`Smoke-проверка production.

Использование:
  node scripts/smoke-production.mjs --url <адрес> [параметры]

Параметры:
  --url <url>       адрес сайта, например https://your-domain.ru
  --topic <slug>    тема для гостевой тренировки, по умолчанию geography
  --help            эта справка

Переменная окружения SMOKE_URL — запасной вариант адреса.`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printUsage();
  process.exit(0);
}

const baseUrl = argValue("--url") ?? process.env.SMOKE_URL;
if (!baseUrl) {
  console.error("Не задан адрес сайта: --url https://your-domain.ru");
  printUsage();
  process.exit(1);
}

const base = new URL(baseUrl);
const topicSlug = argValue("--topic") ?? "geography";

/** Cookie-jar по имени: гость получает подписанную cookie. */
const cookies = new Map();
let stepNumber = 0;

function step(title) {
  stepNumber += 1;
  console.log(`${String(stepNumber).padStart(2, "0")}. ${title}`);
}

function pass(details = "") {
  console.log(`    ✔ ${details || "ок"}`);
}

function die(message) {
  console.error(`\n✘ ${message}`);
  process.exit(1);
}

function rememberCookies(setCookies) {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim();
    if (!pair) continue;

    const separator = pair.indexOf("=");
    if (separator <= 0) continue;

    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (value) cookies.set(name, value);
    else cookies.delete(name);
  }
}

function cookieHeader() {
  return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function call(pathname, init = {}) {
  const headers = new Headers(init.headers);
  // Сервер проверяет Origin у мутаций (CSRF), поэтому шлём свой же origin.
  headers.set("Origin", base.origin);
  if (init.body) headers.set("Content-Type", "application/json");
  const cookie = cookieHeader();
  if (cookie) headers.set("Cookie", cookie);

  const response = await fetch(new URL(pathname, base), {
    ...init,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const setCookies = response.headers.getSetCookie?.() ?? [];
  if (setCookies.length > 0) rememberCookies(setCookies);

  return response;
}

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    die(`Ответ не JSON (${response.status}): ${text.slice(0, 200)}`);
  }
}

async function main() {
  step(`Проверка доступности ${base.origin}`);
  const healthResponse = await call("/api/health").catch((error) => {
    die(`Сайт не отвечает: ${error.message}`);
  });
  if (healthResponse.status !== 200) {
    die(`/api/health вернул ${healthResponse.status} вместо 200 (база недоступна?)`);
  }
  const health = await readJson(healthResponse);
  if (health.db !== "up") die(`/api/health: db=${health.db}`);
  pass("200 и db: up");

  step("Главная и каталог открываются, сайт не закрыт от поисковиков");
  for (const pathname of ["/", "/tests"]) {
    const response = await call(pathname);
    if (response.status !== 200) die(`${pathname} вернул ${response.status}`);
    const robotsHeader = response.headers.get("x-robots-tag") ?? "";
    if (/noindex/i.test(robotsHeader)) {
      die(`${pathname}: неожиданный X-Robots-Tag ${robotsHeader} (это production, не staging?)`);
    }
    const html = await response.text();
    if (!html.includes("Тест")) die(`${pathname}: в ответе нет текста интерфейса`);
  }
  pass("/ и /tests — 200, без noindex");

  step("robots.txt и sitemap.xml отдаются");
  const robotsResponse = await call("/robots.txt");
  if (robotsResponse.status !== 200) die(`/robots.txt вернул ${robotsResponse.status}`);
  const robotsText = await robotsResponse.text();
  if (!robotsText.includes("Sitemap:")) die("/robots.txt не содержит ссылку на Sitemap");
  if (/Disallow:\s*\/\s*$/m.test(robotsText)) die("/robots.txt закрывает весь сайт от индексации");
  const sitemapResponse = await call("/sitemap.xml");
  if (sitemapResponse.status !== 200) die(`/sitemap.xml вернул ${sitemapResponse.status}`);
  const sitemapText = await sitemapResponse.text();
  if (!sitemapText.includes("<urlset")) die("/sitemap.xml не похож на карту сайта");
  pass("robots.txt и sitemap.xml — 200");

  step("OG-карточка отдаёт PNG (шрифты в образе)");
  const ogResponse = await call("/opengraph-image");
  if (ogResponse.status !== 200) die(`/opengraph-image вернул ${ogResponse.status}`);
  const ogType = ogResponse.headers.get("content-type") ?? "";
  if (!ogType.startsWith("image/png")) die(`/opengraph-image отдал ${ogType || "без типа"}`);
  const ogBytes = (await ogResponse.arrayBuffer()).byteLength;
  if (ogBytes < 1000) die(`/opengraph-image вернул ${ogBytes} байт — похоже на ошибку`);
  pass(`image/png, ${ogBytes} байт`);

  step(`Тема «${topicSlug}» в каталоге`);
  const topicResponse = await call(`/api/v1/topics/${topicSlug}`);
  if (topicResponse.status !== 200)
    die(`/api/v1/topics/${topicSlug} вернул ${topicResponse.status}`);
  const topicBody = await readJson(topicResponse);
  const topic = topicBody?.data?.topic;
  if (!topic?.id) die("В ответе темы нет id");
  if (topic.questionCount < 10) die(`В теме ${topic.questionCount} вопросов, нужно минимум 10`);
  pass(`${topic.questionCount} вопросов`);

  step("Старт гостевой тренировки на 10 вопросов");
  const startResponse = await call("/api/v1/attempts", {
    method: "POST",
    body: JSON.stringify({ topicId: topic.id, count: 10 }),
  });
  if (startResponse.status === 429) {
    die("Старт упёрся в rate-limit гостей: подождите или проверьте с другого IP");
  }
  if (startResponse.status !== 201) {
    const body = await readJson(startResponse);
    die(`Старт вернул ${startResponse.status}: ${JSON.stringify(body.error ?? body)}`);
  }
  const startBody = await readJson(startResponse);
  const attemptId = startBody?.data?.attemptId;
  if (!attemptId) die("В ответе старта нет attemptId");
  pass(`попытка ${attemptId}`);

  step("Вопросы не раскрывают правильные ответы");
  const stateResponse = await call(`/api/v1/attempts/${attemptId}`);
  if (stateResponse.status !== 200) die(`Состояние попытки вернуло ${stateResponse.status}`);
  const stateBody = await readJson(stateResponse);
  const questions = stateBody?.data?.attempt?.questions ?? [];
  if (questions.length !== 10) die(`В попытке ${questions.length} вопросов вместо 10`);
  const leaked = questions.filter(
    (question) =>
      question.isCorrect !== null ||
      question.correctOptionId !== null ||
      question.correctText !== null ||
      question.explanation !== null ||
      (question.type === "SINGLE_CHOICE" && question.guessWord !== null) ||
      "accepted" in question ||
      "hints" in question,
  );
  if (leaked.length > 0) die(`До ответа раскрыты правильные ответы в ${leaked.length} вопросах`);
  pass("isCorrect/correctOptionId/correctText/explanation пустые, секретов нет");

  step("Ответы проверяются сервером");
  let correctCount = 0;
  for (const question of questions) {
    const optionId = question.options?.[0]?.id;
    if (!optionId) die(`Вопрос ${question.id} без вариантов ответа`);

    const answerResponse = await call(`/api/v1/attempts/${attemptId}/answers`, {
      method: "POST",
      body: JSON.stringify({ questionId: question.id, optionId }),
    });
    if (answerResponse.status !== 200) {
      const body = await readJson(answerResponse);
      die(`Ответ вернул ${answerResponse.status}: ${JSON.stringify(body.error ?? body)}`);
    }

    const feedback = await readJson(answerResponse);
    if (typeof feedback?.data?.isCorrect !== "boolean") {
      die("Ответ без серверной проверки: нет isCorrect");
    }
    if (question.type === "SINGLE_CHOICE" && feedback.data.correctText !== null) {
      die("У обычного вопроса в ответе появился correctText");
    }
    if (feedback.data.guessWord !== null) {
      die("У обычного вопроса в ответе появился блок guessWord");
    }
    if (feedback.data.isCorrect) correctCount += 1;
  }
  pass(`10 ответов, верных ${correctCount}`);

  step("Завершение и результат");
  const finishResponse = await call(`/api/v1/attempts/${attemptId}/finish`, { method: "POST" });
  if (finishResponse.status !== 200) {
    const body = await readJson(finishResponse);
    die(`Завершение вернуло ${finishResponse.status}: ${JSON.stringify(body.error ?? body)}`);
  }
  const finishBody = await readJson(finishResponse);
  const result = finishBody?.data?.result;
  if (!result) die("В ответе завершения нет результата");
  if (result.answeredCount !== result.questionCount) {
    die(`Отвечено ${result.answeredCount} из ${result.questionCount}`);
  }
  if (result.correctCount !== correctCount) {
    die(`Счёт разошёлся: сервер ${result.correctCount}, ответы ${correctCount}`);
  }
  pass(`${result.correctCount} из ${result.questionCount}, ${result.percent}%`);

  step("Страница результата открывается");
  const resultPage = await call(`/attempts/${attemptId}/result`);
  if (resultPage.status !== 200) die(`Страница результата вернула ${resultPage.status}`);
  pass("/attempts/<id>/result — 200");

  console.log("\nSmoke-проверка production пройдена.");
}

await main().catch((error) => {
  die(error instanceof Error ? error.message : String(error));
});
