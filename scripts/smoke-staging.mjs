/**
 * Smoke-сценарий staging-стенда (OPS-01).
 *
 * Проверяет то, что нельзя проверить unit-тестами: стенд отвечает, БД жива,
 * письмо доходит, регистрация подтверждается, вход работает, тренировка
 * стартует, ответы проверяются на сервере и результат сохраняется.
 *
 * Запуск с машины, у которой есть доступ к стенду и к Mailpit:
 *   node scripts/smoke-staging.mjs --url https://stage.example.ru \
 *     --basic preview:пароль --mailpit http://127.0.0.1:8025
 *
 * Локальная проверка без Mailpit (письма в logs/dev-mail.log):
 *   node scripts/smoke-staging.mjs --url http://localhost:3000 --mail-log logs/dev-mail.log
 *
 * Коды возврата: 0 — все шаги прошли, 1 — первый неудачный шаг.
 */
import { readFile } from "node:fs/promises";

const TIMEOUT_MS = 20_000;
const MAIL_WAIT_MS = 20_000;

const argv = process.argv.slice(2);

function argValue(name) {
  const index = argv.indexOf(name);
  return index === -1 ? null : (argv[index + 1] ?? null);
}

function hasFlag(name) {
  return argv.includes(name);
}

function printUsage() {
  console.log(`Smoke-проверка staging.

Использование:
  node scripts/smoke-staging.mjs --url <адрес> [параметры]

Параметры:
  --url <url>          адрес стенда, например https://stage.example.ru
  --basic <user:pass>  логин и пароль basic auth (закрытый staging)
  --mailpit <url>      API Mailpit, по умолчанию http://127.0.0.1:8025
  --mail-log <path>    читать письма из файла (локальный MAIL_TRANSPORT=log)
  --topic <slug>       тема для тренировки, по умолчанию geography
  --help               эта справка

Переменные окружения-запасные варианты: SMOKE_URL, SMOKE_BASIC
(пароль не остаётся в истории команд и в списке процессов).`);
}

if (hasFlag("--help") || hasFlag("-h")) {
  printUsage();
  process.exit(0);
}

const baseUrl = argValue("--url") ?? process.env.SMOKE_URL;
if (!baseUrl) {
  console.error("Не задан адрес стенда: --url https://stage.example.ru");
  printUsage();
  process.exit(1);
}

if (argv.includes("--basic") && argValue("--basic") === null) {
  console.error("Параметр --basic требует значение вида логин:пароль");
  process.exit(1);
}

const base = new URL(baseUrl);
const mailpitUrl = argValue("--mailpit") ?? process.env.MAILPIT_URL ?? "http://127.0.0.1:8025";
const mailLogPath = argValue("--mail-log");
const topicSlug = argValue("--topic") ?? "geography";

const basicCredentials = argValue("--basic") ?? process.env.SMOKE_BASIC;
const basicAuth = basicCredentials
  ? `Basic ${Buffer.from(basicCredentials, "utf8").toString("base64")}`
  : null;

const email = `smoke-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
const emailLabel = email.replace(/^[^@]+/, "smoke-***");
const password = "Smoke-Test-2026!";

/** Cookie-jar по имени: сервер может выставить несколько cookie за сессию. */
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

/** Сохраняет cookie из Set-Cookie, разбирая пары «имя=значение». */
function rememberCookies(setCookies) {
  for (const header of setCookies) {
    const pair = header.split(";")[0]?.trim();
    if (!pair) continue;

    const separator = pair.indexOf("=");
    if (separator <= 0) continue;

    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    // Пустое значение — сервер удаляет cookie.
    if (value) cookies.set(name, value);
    else cookies.delete(name);
  }
}

function cookieHeader() {
  return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function call(pathname, init = {}) {
  const headers = new Headers(init.headers);
  if (basicAuth) headers.set("Authorization", basicAuth);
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractVerifyToken(html) {
  const match = html.match(/\/verify-email\?token=[^"'\s<]+/);
  if (!match) return null;

  const url = new URL(match[0], base);
  return url.searchParams.get("token");
}

async function tokenFromMailpit() {
  const deadline = Date.now() + MAIL_WAIT_MS;

  while (Date.now() < deadline) {
    const listResponse = await fetch(`${mailpitUrl.replace(/\/$/, "")}/api/v1/messages?limit=50`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => null);

    if (listResponse?.ok) {
      const list = await listResponse.json();
      for (const message of list.messages ?? []) {
        const recipients = (message.To ?? []).map((item) =>
          String(item.Address ?? "").toLowerCase(),
        );
        if (!recipients.includes(email.toLowerCase())) continue;

        const detailResponse = await fetch(
          `${mailpitUrl.replace(/\/$/, "")}/api/v1/message/${message.ID}`,
          { signal: AbortSignal.timeout(TIMEOUT_MS) },
        ).catch(() => null);
        if (!detailResponse?.ok) continue;

        const detail = await detailResponse.json();
        const token = extractVerifyToken(`${detail.HTML ?? ""}\n${detail.Text ?? ""}`);
        if (token) return token;
      }
    }

    await sleep(700);
  }

  return null;
}

async function tokenFromLog() {
  const deadline = Date.now() + MAIL_WAIT_MS;

  while (Date.now() < deadline) {
    const content = await readFile(mailLogPath, "utf8").catch(() => "");
    const emailIndex = content.lastIndexOf(email);
    if (emailIndex !== -1) {
      const token = extractVerifyToken(content.slice(emailIndex));
      if (token) return token;
    }
    await sleep(700);
  }

  return null;
}

async function main() {
  step(`Проверка доступности ${base.origin}`);
  const healthResponse = await call("/api/health").catch((error) => {
    die(`Стенд не отвечает: ${error.message}`);
  });
  if (healthResponse.status !== 200) {
    die(`/api/health вернул ${healthResponse.status} вместо 200 (база недоступна?)`);
  }
  const health = await readJson(healthResponse);
  if (health.db !== "up") die(`/api/health: db=${health.db}`);
  pass("200 и db: up");

  step("Главная страница и каталог открываются");
  for (const pathname of ["/", "/tests"]) {
    const response = await call(pathname);
    if (response.status !== 200) die(`${pathname} вернул ${response.status}`);
    const html = await response.text();
    if (!html.includes("Тест")) die(`${pathname}: в ответе нет текста интерфейса`);
  }
  pass("/ и /tests — 200");

  step("OG-карточка отдаёт PNG (шрифты в образе)");
  const ogResponse = await call("/opengraph-image");
  if (ogResponse.status !== 200) die(`/opengraph-image вернул ${ogResponse.status}`);
  const ogType = ogResponse.headers.get("content-type") ?? "";
  if (!ogType.startsWith("image/png")) die(`/opengraph-image отдал ${ogType || "без типа"}`);
  const ogBytes = (await ogResponse.arrayBuffer()).byteLength;
  if (ogBytes < 1000) die(`/opengraph-image вернул ${ogBytes} байт — похоже на ошибку`);
  pass(`image/png, ${ogBytes} байт`);

  step("Регистрация тестового пользователя");
  const registerResponse = await call("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      acceptedTerms: true,
      acceptedPrivacy: true,
      timezone: "Europe/Moscow",
    }),
  });
  if (registerResponse.status === 429) {
    die("Регистрация упёрлась в rate-limit: подождите час или проверьте с другого IP");
  }
  if (registerResponse.status !== 202) {
    const body = await readJson(registerResponse);
    die(`Регистрация вернула ${registerResponse.status}: ${JSON.stringify(body.error ?? body)}`);
  }
  pass("202 verification_sent");

  step("Письмо с подтверждением");
  const token = mailLogPath ? await tokenFromLog() : await tokenFromMailpit();
  if (!token) {
    die(
      mailLogPath
        ? `В ${mailLogPath} нет письма для ${emailLabel}`
        : `Письмо не появилось в Mailpit (${mailpitUrl}). Проверьте SMTP-связку app → mailpit.`,
    );
  }
  pass("токен подтверждения получен");

  step("Подтверждение почты");
  const verifyResponse = await call("/api/v1/auth/verify-email", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
  if (verifyResponse.status !== 200) {
    const body = await readJson(verifyResponse);
    die(`Подтверждение вернуло ${verifyResponse.status}: ${JSON.stringify(body.error ?? body)}`);
  }
  pass("200 verified");

  step("Вход");
  const loginResponse = await call("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  if (loginResponse.status !== 200) {
    const body = await readJson(loginResponse);
    die(`Вход вернул ${loginResponse.status}: ${JSON.stringify(body.error ?? body)}`);
  }
  if (cookies.size === 0) die("Вход не выдал cookie сессии");
  pass("сессия получена");

  step(`Тема «${topicSlug}» в каталоге`);
  const topicResponse = await call(`/api/v1/topics/${topicSlug}`);
  if (topicResponse.status !== 200)
    die(`/api/v1/topics/${topicSlug} вернул ${topicResponse.status}`);
  const topicBody = await readJson(topicResponse);
  const topic = topicBody?.data?.topic;
  if (!topic?.id) die("В ответе темы нет id");
  if (topic.questionCount < 10) die(`В теме ${topic.questionCount} вопросов, нужно минимум 10`);
  pass(`${topic.questionCount} вопросов`);

  step("Старт тренировки на 10 вопросов");
  const startResponse = await call("/api/v1/attempts", {
    method: "POST",
    body: JSON.stringify({ topicId: topic.id, count: 10 }),
  });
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

  console.log("\nSmoke-проверка пройдена.");
}

await main().catch((error) => {
  die(error instanceof Error ? error.message : String(error));
});
