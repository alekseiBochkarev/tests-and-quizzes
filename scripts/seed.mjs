/**
 * Идемпотентный сид демо-контента.
 *
 * Запуск: npm run db:seed
 * Повторный запуск обновляет тексты по стабильным id и не трогает
 * пользователей, попытки и прогресс.
 *
 * ВАЖНО: контент в scripts/seed/content — демонстрационный.
 * Перед бетой его заменяет импорт из forms_writer с факт-чеком.
 */
import "dotenv/config";
import { Client } from "pg";

import { catalog } from "./seed/content/index.mjs";

const now = new Date();

// Готовый выпуск: 10–12 вопросов. Демо-выпуск берёт первые 10 вопросов темы.
const QUIZ_MIN_QUESTIONS = 10;
const QUIZ_QUESTION_LIMIT = 10;

/**
 * Оформление тем (VIS-01). Заполняем только пустое поле `themeKey`, чтобы
 * повторный сид не перезаписал выбор редактора в админке. Тем `cooking` и
 * `nostalgia` в сиде пока нет — их ключи появятся вместе с контентом.
 */
const THEME_KEY_BY_SLUG = {
  "soviet-cinema": "cinema",
  music: "music",
  literature: "literature",
  history: "history",
  geography: "geography",
  animals: "animals",
  "harry-potter": "magic",
};

function assertContent() {
  const seenTopicSlugs = new Set();

  for (const category of catalog) {
    if (!category.slug || !category.title) {
      throw new Error(`Раздел без slug/title: ${JSON.stringify(category)}`);
    }

    for (const topic of category.topics) {
      if (seenTopicSlugs.has(topic.slug)) {
        throw new Error(`Повторяющийся slug темы: ${topic.slug}`);
      }
      seenTopicSlugs.add(topic.slug);

      if (!Array.isArray(topic.questions) || topic.questions.length === 0) {
        throw new Error(`Тема ${topic.slug} без вопросов`);
      }

      for (const [index, question] of topic.questions.entries()) {
        if (!question.text || !question.explanation) {
          throw new Error(`Вопрос ${topic.slug}#${index + 1} без текста или объяснения`);
        }

        // «Угадайте слово»: вместо вариантов — принятые ответы и подсказки.
        if (Array.isArray(question.answers)) {
          if (question.answers.length === 0 || question.answers.some((item) => !item.trim())) {
            throw new Error(`Вопрос ${topic.slug}#${index + 1}: пустой список ответов`);
          }
          if (
            question.hints !== undefined &&
            (!Array.isArray(question.hints) || question.hints.some((item) => !item.trim()))
          ) {
            throw new Error(`Вопрос ${topic.slug}#${index + 1}: некорректные подсказки`);
          }
          if (Array.isArray(question.options)) {
            throw new Error(`Вопрос ${topic.slug}#${index + 1}: у «Угадайте слово» не бывает вариантов`);
          }
          continue;
        }

        if (!Array.isArray(question.options) || question.options.length !== 4) {
          throw new Error(`Вопрос ${topic.slug}#${index + 1}: нужно ровно 4 варианта`);
        }
        if (
          !Number.isInteger(question.correctIndex) ||
          question.correctIndex < 0 ||
          question.correctIndex >= question.options.length
        ) {
          throw new Error(`Вопрос ${topic.slug}#${index + 1}: некорректный correctIndex`);
        }
        if (new Set(question.options).size !== question.options.length) {
          throw new Error(`Вопрос ${topic.slug}#${index + 1}: повторяющиеся варианты`);
        }
      }
    }
  }
}

async function upsertCategory(client, category, order) {
  const id = `seed-cat-${category.slug}`;
  await client.query(
    `INSERT INTO "Category" (id, slug, title, description, "order", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     ON CONFLICT (id) DO UPDATE SET
       slug = EXCLUDED.slug,
       title = EXCLUDED.title,
       description = EXCLUDED.description,
       "order" = EXCLUDED."order",
       "updatedAt" = EXCLUDED."updatedAt"`,
    [id, category.slug, category.title, category.description ?? null, order, now],
  );
  return id;
}

async function upsertTopic(client, topic, categoryId, order) {
  const id = `seed-topic-${topic.slug}`;
  await client.query(
    `INSERT INTO "Topic" (id, "categoryId", slug, title, description, "order", status, "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, 'PUBLISHED', $7, $7)
     ON CONFLICT (id) DO UPDATE SET
       "categoryId" = EXCLUDED."categoryId",
       slug = EXCLUDED.slug,
       title = EXCLUDED.title,
       description = EXCLUDED.description,
       "order" = EXCLUDED."order",
       -- status не перезаписываем: архив темы — решение редактора, сид его не отменяет.
       "updatedAt" = EXCLUDED."updatedAt"`,
    [id, categoryId, topic.slug, topic.title, topic.description ?? null, order, now],
  );
  return id;
}

async function fillTopicThemeKey(client, slug, topicId) {
  const themeKey = THEME_KEY_BY_SLUG[slug];
  if (!themeKey) return;

  await client.query(
    `UPDATE "Topic" SET "themeKey" = $2 WHERE id = $1 AND "themeKey" IS NULL`,
    [topicId, themeKey],
  );
}

async function upsertQuestion(client, topic, question, index, topicId) {
  const questionId = `seed-q-${topic.slug}-${index + 1}`;
  const version = 1;
  const isGuessWord = Array.isArray(question.answers);
  const type = isGuessWord ? "GUESS_WORD" : "SINGLE_CHOICE";
  // Публичные настройки формата: секретов здесь нет, ответ лежит в QuestionAnswer.
  const payload = isGuessWord
    ? JSON.stringify({
        attempts: 2,
        hints: Array.isArray(question.hints) && question.hints.length > 0 ? question.hints.length : 2,
        letters: null,
      })
    : null;

  await client.query(
    `INSERT INTO "Question"
       (id, "topicId", type, text, explanation, difficulty, status, "isDemo", "contentHash", version, payload, "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, 2, 'PUBLISHED', true, $6, $7, $8, $9, $9)
     ON CONFLICT (id) DO UPDATE SET
       "topicId" = EXCLUDED."topicId",
       type = EXCLUDED.type,
       text = EXCLUDED.text,
       explanation = EXCLUDED.explanation,
       -- status и isDemo намеренно не перезаписываются: импорт реального
       -- контента скрывает демо-вопросы (ARCHIVED), и повторный сид не должен
       -- возвращать их в каталог.
       "contentHash" = EXCLUDED."contentHash",
       version = EXCLUDED.version,
       payload = EXCLUDED.payload,
       "updatedAt" = EXCLUDED."updatedAt"`,
    [
      questionId,
      topicId,
      type,
      question.text,
      question.explanation,
      `${topic.slug}-${index + 1}`,
      version,
      payload,
      now,
    ],
  );

  if (isGuessWord) {
    // Формат мог смениться: старые варианты и секрет не должны остаться.
    await client.query(`DELETE FROM "QuestionOption" WHERE "questionId" = $1`, [questionId]);

    const accepted = question.answers.map((item) => item.trim()).filter(Boolean);
    const hints = Array.isArray(question.hints) ? question.hints : [];
    await client.query(
      `INSERT INTO "QuestionAnswer" ("questionId", accepted, hints, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT ("questionId") DO UPDATE SET
         accepted = EXCLUDED.accepted,
         hints = EXCLUDED.hints,
         "updatedAt" = EXCLUDED."updatedAt"`,
      [questionId, accepted, hints, now],
    );
    return;
  }

  // Вопрос вернулся к обычному формату: секретный ответ больше не нужен.
  await client.query(`DELETE FROM "QuestionAnswer" WHERE "questionId" = $1`, [questionId]);

  for (const [optionIndex, optionText] of question.options.entries()) {
    const optionId = `seed-o-${topic.slug}-${index + 1}-${optionIndex + 1}`;
    await client.query(
      `INSERT INTO "QuestionOption" (id, "questionId", text, "isCorrect", "order")
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         "questionId" = EXCLUDED."questionId",
         text = EXCLUDED.text,
         "isCorrect" = EXCLUDED."isCorrect",
         "order" = EXCLUDED."order"`,
      [optionId, questionId, optionText, optionIndex === question.correctIndex, optionIndex],
    );
  }
}

async function upsertQuiz(client, topic, topicId) {
  if (topic.questions.length < QUIZ_MIN_QUESTIONS) return false;

  const quizId = `seed-quiz-${topic.slug}`;

  // Реальный выпуск собирает `npm run db:releases`; повторный сид не должен
  // затирать его состав ссылками на архивные демо-вопросы.
  const existing = await client.query(
    `SELECT "isDemo" FROM "Quiz"
      WHERE id = $1 OR ("topicId" = $2 AND slug = 'release-1')
      LIMIT 1`,
    [quizId, topicId],
  );
  if (existing.rowCount > 0 && existing.rows[0].isDemo === false) return false;

  const title = `${topic.title}: основной выпуск`;
  const description = `Набор из ${QUIZ_QUESTION_LIMIT} вопросов по теме «${topic.title}».`;

  await client.query(
    `INSERT INTO "Quiz" (id, "topicId", slug, title, description, status, "isDemo", "createdAt", "updatedAt")
     VALUES ($1, $2, 'release-1', $3, $4, 'PUBLISHED', true, $5, $5)
     ON CONFLICT (id) DO UPDATE SET
       "topicId" = EXCLUDED."topicId",
       slug = EXCLUDED.slug,
       title = EXCLUDED.title,
       description = EXCLUDED.description,
       -- status не перезаписываем: архивация выпуска — решение редактора,
       -- повторный сид не должен возвращать его в каталог.
       "updatedAt" = EXCLUDED."updatedAt"`,
    [quizId, topicId, title, description, now],
  );

  // Пересобираем состав только этого демо-выпуска: если контент сократился,
  // лишние позиции не должны остаться в наборе.
  await client.query(`DELETE FROM "QuizQuestion" WHERE "quizId" = $1`, [quizId]);

  const selected = topic.questions.slice(0, QUIZ_QUESTION_LIMIT);
  for (const [index] of selected.entries()) {
    await client.query(
      `INSERT INTO "QuizQuestion" (id, "quizId", "questionId", "order")
       VALUES ($1, $2, $3, $4)`,
      [
        `seed-qq-${topic.slug}-${index + 1}`,
        quizId,
        `seed-q-${topic.slug}-${index + 1}`,
        index,
      ],
    );
  }

  return true;
}

async function main() {
  assertContent();

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL не задан. Проверьте .env или переменные окружения.");
  }

  const client = new Client({ connectionString });
  await client.connect();

  let topicCount = 0;
  let questionCount = 0;
  let quizCount = 0;

  try {
    await client.query("BEGIN");

    for (const [categoryIndex, category] of catalog.entries()) {
      const categoryId = await upsertCategory(client, category, categoryIndex);

      for (const [topicIndex, topic] of category.topics.entries()) {
        const topicId = await upsertTopic(
          client,
          topic,
          categoryId,
          categoryIndex * 100 + topicIndex,
        );
        await fillTopicThemeKey(client, topic.slug, topicId);
        topicCount += 1;

        for (const [questionIndex, question] of topic.questions.entries()) {
          await upsertQuestion(client, topic, question, questionIndex, topicId);
          questionCount += 1;
        }

        if (await upsertQuiz(client, topic, topicId)) {
          quizCount += 1;
        }
      }
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }

  console.log(
    `Сид завершён: ${catalog.length} разделов, ${topicCount} тем, ${questionCount} вопросов, ${quizCount} выпусков.`,
  );
}

main().catch((error) => {
  console.error("Сид не выполнен:", error);
  process.exitCode = 1;
});
