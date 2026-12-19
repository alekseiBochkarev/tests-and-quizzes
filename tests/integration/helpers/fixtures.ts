import { randomBytes } from "node:crypto";

import { afterAll, beforeAll } from "vitest";

import { prisma } from "@/lib/db";
import { ContentStatus } from "@/lib/generated/prisma/enums";

/**
 * Общие фикстуры интеграционных тестов (QA-01).
 *
 * Каждый прогон получает уникальный префикс, поэтому тесты не зависят от
 * демо-контента и не конфликтуют с e2e. Созданные пользователи, разделы, темы
 * и вопросы удаляются в afterAll; чужие данные (сид, аккаунты e2e) не
 * затрагиваются.
 */

let sequence = 0;

function runPrefix(): string {
  return `it-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

export type FixtureQuestion = {
  id: string;
  topicId: string;
  text: string;
  explanation: string;
  options: Array<{ id: string; text: string; order: number; isCorrect: boolean }>;
  correctOptionId: string;
  wrongOptionId: string;
};

export type FixtureContent = {
  categoryId: string;
  topics: Array<{ id: string; slug: string; title: string }>;
  questions: FixtureQuestion[];
};

export type FixtureUser = {
  id: string;
  email: string;
  isGuest: boolean;
  timezone: string;
};

export function createIntegrationFixture() {
  const prefix = runPrefix();
  const userIds = new Set<string>();
  const categoryIds = new Set<string>();
  const topicIds = new Set<string>();

  function unique(part: string): string {
    sequence += 1;
    return `${prefix}-${sequence}-${part}`;
  }

  async function createUser(
    options: { isGuest?: boolean; timezone?: string; email?: string } = {},
  ): Promise<FixtureUser> {
    const isGuest = options.isGuest ?? false;
    const suffix = unique("user");
    const email =
      options.email ?? (isGuest ? `guest-${suffix}@guest.invalid` : `${suffix}@example.com`);

    const user = await prisma.user.create({
      data: {
        email,
        emailNormalized: email.toLowerCase(),
        passwordHash: isGuest ? null : "integration-test-password-hash",
        name: isGuest ? null : "Интеграционный тест",
        isGuest,
        emailVerifiedAt: isGuest ? null : new Date(),
        timezone: options.timezone ?? "Europe/Moscow",
      },
      select: { id: true, email: true, isGuest: true, timezone: true },
    });

    userIds.add(user.id);
    return user;
  }

  /**
   * Создаёт раздел и темы с опубликованными вопросами и четырьмя вариантами.
   * `counts` — число вопросов в каждой теме; по умолчанию одна тема на 10.
   */
  async function createContent(counts: number | number[] = 10): Promise<FixtureContent> {
    const questionCounts = Array.isArray(counts) ? counts : [counts];
    const category = await prisma.category.create({
      data: {
        slug: unique("category"),
        title: unique("Раздел"),
        description: "Временный раздел интеграционного теста",
        order: 0,
      },
      select: { id: true },
    });
    categoryIds.add(category.id);

    const topics: FixtureContent["topics"] = [];
    const questions: FixtureQuestion[] = [];

    for (const [topicIndex, questionCount] of questionCounts.entries()) {
      const topicSlug = unique("topic");
      const topic = await prisma.topic.create({
        data: {
          categoryId: category.id,
          slug: topicSlug,
          title: `Тема ${topicIndex + 1} ${prefix}`,
          description: "Временная тема интеграционного теста",
          order: topicIndex,
          status: ContentStatus.PUBLISHED,
        },
        select: { id: true, slug: true, title: true },
      });
      topicIds.add(topic.id);
      topics.push(topic);

      for (let index = 0; index < questionCount; index += 1) {
        const correctIndex = index % 4;
        const optionTexts = [0, 1, 2, 3].map(
          (optionIndex) => `Вариант ${optionIndex + 1} вопроса ${index + 1}`,
        );
        const explanation = `Объяснение вопроса ${index + 1}`;

        const created = await prisma.question.create({
          data: {
            topicId: topic.id,
            type: "SINGLE_CHOICE",
            text: `Вопрос ${index + 1} темы ${topicIndex + 1} ${prefix}`,
            explanation,
            difficulty: 2,
            status: ContentStatus.PUBLISHED,
            isDemo: false,
            version: 1,
            options: {
              create: optionTexts.map((text, optionIndex) => ({
                text,
                order: optionIndex,
                isCorrect: optionIndex === correctIndex,
              })),
            },
          },
          select: {
            id: true,
            options: {
              orderBy: { order: "asc" },
              select: { id: true, text: true, order: true, isCorrect: true },
            },
          },
        });

        const correctOption = created.options.find((option) => option.isCorrect);
        const wrongOption = created.options.find((option) => !option.isCorrect);
        if (!correctOption || !wrongOption) {
          throw new Error("Фикстура вопроса должна содержать верный и неверный варианты.");
        }

        questions.push({
          id: created.id,
          topicId: topic.id,
          text: `Вопрос ${index + 1} темы ${topicIndex + 1} ${prefix}`,
          explanation,
          options: created.options,
          correctOptionId: correctOption.id,
          wrongOptionId: wrongOption.id,
        });
      }
    }

    return { categoryId: category.id, topics, questions };
  }

  async function cleanup(): Promise<void> {
    const users = [...userIds];
    const topics = [...topicIds];
    const categories = [...categoryIds];

    if (users.length > 0) {
      // AuditLog не каскадится: удаляем записи по субъекту и автору до пользователей.
      await prisma.auditLog.deleteMany({
        where: {
          OR: [{ actorUserId: { in: users } }, { entityId: { in: users } }],
        },
      });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    }

    if (topics.length > 0) {
      await prisma.quiz.deleteMany({ where: { topicId: { in: topics } } });
      await prisma.question.deleteMany({ where: { topicId: { in: topics } } });
      await prisma.topic.deleteMany({ where: { id: { in: topics } } });
    }

    if (categories.length > 0) {
      await prisma.category.deleteMany({ where: { id: { in: categories } } });
    }
  }

  return {
    prefix,
    unique,
    createUser,
    createContent,
    cleanup,
  };
}

export type IntegrationFixture = ReturnType<typeof createIntegrationFixture>;

/** Регистрирует проверку схемы до тестов, очистку фикстур и закрытие пула после. */
export function registerIntegrationFixture(): IntegrationFixture {
  const fixture = createIntegrationFixture();

  beforeAll(async () => {
    // Проверяем, что тесты действительно подключены к тестовой БД, а не к dev.
    const rows = await prisma.$queryRaw<Array<{ current_database: string }>>`
      SELECT current_database()
    `;
    const databaseName = rows[0]?.current_database ?? "";
    if (databaseName === "quiz") {
      throw new Error("Интеграционные тесты подключены к dev-БД quiz — остановлено.");
    }
  });

  afterAll(async () => {
    try {
      await fixture.cleanup();
    } finally {
      await prisma.$disconnect();
    }
  });

  return fixture;
}
