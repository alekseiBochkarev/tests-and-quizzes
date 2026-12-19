import path from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Демо-раздел «Тесты для тех, кто помнит СССР» живёт в `scripts/seed/content`
 * и не проходит через `content/batches` (там партии ровно по 60 вопросов).
 * Тест держит те же инварианты, что и сид, и не даёт разделу «поехать»
 * при правках контента.
 */
interface SeedQuestion {
  text: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface SeedTopic {
  slug: string;
  title: string;
  description: string;
  questions: SeedQuestion[];
}

interface SeedCategory {
  slug: string;
  title: string;
  description: string;
  topics: SeedTopic[];
}

const contentUrl = pathToFileURL(
  path.join(process.cwd(), "scripts", "seed", "content", "ussr.mjs"),
).href;

const seedModule = (await import(contentUrl)) as { ussrCategory: SeedCategory };
const ussrCategory = seedModule.ussrCategory;

const expectedTopicSizes: Record<string, number> = {
  "ussr-achievements": 10,
  "ussr-memories": 15,
  "ussr-toys": 15,
  "ussr-school": 15,
  "ussr-pioneers": 15,
  "ussr-cartoons": 15,
  "ussr-holidays": 15,
  "ussr-sport": 15,
  "ussr-travel": 15,
  "ussr-food": 15,
  "ussr-tech": 11,
};

const bannedUiTerms = ["xp", "mastery", "streak", "лидерборд", "квиз"];

describe("раздел «Тесты для тех, кто помнит СССР»", () => {
  it("содержит 11 тем и 156 вопросов", () => {
    expect(ussrCategory.slug).toBe("ussr");
    expect(ussrCategory.title).toBe("Тесты для тех, кто помнит СССР");
    expect(ussrCategory.topics).toHaveLength(11);

    const actualSizes = Object.fromEntries(
      ussrCategory.topics.map((topic) => [topic.slug, topic.questions.length]),
    );
    expect(actualSizes).toEqual(expectedTopicSizes);

    const total = ussrCategory.topics.reduce((sum, topic) => sum + topic.questions.length, 0);
    expect(total).toBe(156);
  });

  it("у тем и вопросов нет повторов", () => {
    const topicSlugs = new Set<string>();
    const questionTexts = new Set<string>();

    for (const topic of ussrCategory.topics) {
      expect(topic.slug.trim(), "пустой slug темы").not.toBe("");
      expect(topic.title.trim(), `пустое название темы ${topic.slug}`).not.toBe("");
      expect(topic.description.trim(), `пустое описание темы ${topic.slug}`).not.toBe("");
      expect(topicSlugs.has(topic.slug), `повтор темы ${topic.slug}`).toBe(false);
      topicSlugs.add(topic.slug);

      for (const question of topic.questions) {
        const key = question.text.trim().toLowerCase();
        expect(key, `пустой текст вопроса в ${topic.slug}`).not.toBe("");
        expect(questionTexts.has(key), `повтор вопроса в ${topic.slug}`).toBe(false);
        questionTexts.add(key);
      }
    }
  });

  it("в каждом вопросе четыре разных варианта, корректный ответ и объяснение", () => {
    for (const topic of ussrCategory.topics) {
      for (const question of topic.questions) {
        expect(question.options, `варианты: ${question.text}`).toHaveLength(4);
        expect(
          new Set(question.options.map((option) => option.trim())).size,
          `повтор варианта: ${question.text}`,
        ).toBe(4);
        expect(Number.isInteger(question.correctIndex), `correctIndex: ${question.text}`).toBe(
          true,
        );
        expect(question.correctIndex, `correctIndex: ${question.text}`).toBeGreaterThanOrEqual(0);
        expect(question.correctIndex, `correctIndex: ${question.text}`).toBeLessThan(4);
        expect(question.explanation.trim(), `объяснение: ${question.text}`).not.toBe("");
      }
    }
  });

  it("в текстах для интерфейса нет запрещённых терминов", () => {
    const texts = [
      ussrCategory.title,
      ussrCategory.description,
      ...ussrCategory.topics.flatMap((topic) => [
        topic.title,
        topic.description,
        ...topic.questions.flatMap((question) => [
          question.text,
          question.explanation,
          ...question.options,
        ]),
      ]),
    ];

    for (const text of texts) {
      const normalized = text.toLowerCase();
      for (const term of bannedUiTerms) {
        expect(normalized.includes(term), `«${term}» в тексте: ${text}`).toBe(false);
      }
    }
  });
});
