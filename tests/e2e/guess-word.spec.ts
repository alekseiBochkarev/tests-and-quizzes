import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { login, registerAndVerify } from "./helpers";

/**
 * LRN-07: формат «Угадайте слово» на демо-выпуске «Загадки».
 *
 * Проверяем то, что нельзя проверить unit-тестами: попытки не закрывают вопрос
 * раньше времени, подсказка выдаётся по одной, ответ остаётся на сервере, а
 * после исчерпания попыток показывается слово и баллы за участие.
 */

const TOPIC_SLUG = "riddles";
const QUIZ_TITLE = "Загадки: основной выпуск";

const REMAINING_WORDS = ["зеркало", "зонт", "игла", "эхо", "тень", "компас", "лимон", "медведь"];

async function submitWord(page: Page, word: string): Promise<void> {
  await page.getByLabel("Ваш ответ").fill(word);
  await page.getByRole("button", { name: "Проверить слово" }).click();
}

test.describe("Угадайте слово", () => {
  test("подсказка, частичные баллы и разбор выпуска", async ({ page }) => {
    const email = await registerAndVerify(page, "guess-word");
    await login(page, email);
    await expect(page).toHaveURL(/\/account$/);

    await page.goto(`/tests/${TOPIC_SLUG}`);
    await expect(page.getByRole("heading", { name: "Загадки", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Готовые выпуски" })).toBeVisible();

    // В теме только загадки: обычная тренировка не предлагается.
    await expect(page.getByRole("button", { name: /^Начать/ })).toHaveCount(0);

    await page.getByRole("link", { name: "Открыть выпуск" }).first().click();
    await expect(page.getByRole("heading", { name: QUIZ_TITLE, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Начать выпуск: 10 вопросов" }).click();

    await expect(page).toHaveURL(/\/attempts\/[^/]+$/);
    await expect(page.getByText("Вопрос 1 из 10")).toBeVisible();
    await expect(page.getByText("Попытка 1 из 2")).toBeVisible();

    // Английская раскладка — не ошибка знания: попытка не тратится.
    await submitWord(page, "hflecuf");
    await expect(page.getByText(/Похоже, включена английская раскладка/)).toBeVisible();
    await expect(page.getByText("Попытка 1 из 2")).toBeVisible();

    // Неверная попытка расходуется, но вопрос остаётся открытым.
    await submitWord(page, "неверноеслово");
    await expect(page.getByText("Попытка 2 из 2")).toBeVisible();
    await expect(page.getByText("«неверноеслово» — неверно")).toBeVisible();
    await expect(page.getByText("Неверно", { exact: true })).toHaveCount(0);

    // Подсказка выдаётся по одной и снимает баллы.
    await page.getByRole("button", { name: "Показать подсказку (осталось 2)" }).click();
    await expect(page.getByText("Подсказка 1.")).toBeVisible();
    await expect(page.getByText("Слово начинается на «Р».")).toBeVisible();
    await expect(page.getByRole("button", { name: "Показать подсказку (осталось 1)" })).toBeVisible();

    // Верно со второй попытки с подсказкой: 6 − 2 = 4 балла.
    await submitWord(page, "радуга");
    await expect(page.getByText("Верно", { exact: true })).toBeVisible();
    await expect(page.getByText("Начислено баллов: 4")).toBeVisible();
    await page.getByRole("button", { name: "Следующий вопрос" }).click();

    // Вторая загадка: две неверные попытки закрывают вопрос.
    await expect(page.getByText("Вопрос 2 из 10")).toBeVisible();
    await submitWord(page, "паровоз");
    await expect(page.getByText("Попытка 2 из 2")).toBeVisible();
    await submitWord(page, "самовар");
    await expect(page.getByText("Неверно", { exact: true })).toBeVisible();
    await expect(page.getByText("Загаданное слово: «часы».")).toBeVisible();
    await expect(page.getByText("Баллы за участие: 2")).toBeVisible();
    await page.getByRole("button", { name: "Следующий вопрос" }).click();

    // Остальные загадки — верно с первой попытки.
    for (const [index, word] of REMAINING_WORDS.entries()) {
      const number = index + 3;
      await expect(page.getByText(`Вопрос ${number} из 10`)).toBeVisible();
      await submitWord(page, word);
      await expect(page.getByText("Верно", { exact: true })).toBeVisible();

      if (number < 10) {
        await page.getByRole("button", { name: "Следующий вопрос" }).click();
      }
    }

    await page.getByRole("button", { name: "Показать результат" }).click();
    await expect(page).toHaveURL(/\/attempts\/[^/]+\/result$/);
    await expect(page.getByText(`Выпуск «${QUIZ_TITLE}»`)).toBeVisible();
    await expect(page.getByText("9 из 10 вопросов верно")).toBeVisible();

    // Разбор показывает последнюю попытку и загаданное слово.
    await expect(page.getByText("Ваш ответ: самовар")).toBeVisible();
    await expect(page.getByText("Правильный ответ: часы")).toBeVisible();

    // Повторение собирает только обычные вопросы: для загадок его нет.
    await expect(page.getByRole("heading", { name: "Закрепить" })).toHaveCount(0);
  });
});
