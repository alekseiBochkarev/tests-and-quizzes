import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { login, registerAndVerify } from "./helpers";

/**
 * GST-01 + GST-02: гость проходит тренировку без входа, затем регистрируется
 * в том же браузере. Cookie гостя сохраняется, а после входа прогресс
 * переносится на аккаунт одной транзакцией.
 */

const TOPIC_SLUG = "history";
const TOPIC_TITLE = "История";

async function answerCurrentQuestion(page: Page): Promise<void> {
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: "Ответить" }).click();
  await expect(
    page.getByText("Верно", { exact: true }).or(page.getByText("Неверно", { exact: true })),
  ).toBeVisible();
}

test.describe("Гостевой режим и перенос прогресса", () => {
  test("гость проходит тест, сохраняет результаты — история переносится", async ({ page }) => {
    await page.goto(`/tests/${TOPIC_SLUG}`);
    await page.getByRole("button", { name: "Начать: 10 вопросов" }).click();
    await expect(page).toHaveURL(/\/attempts\/[^/]+$/);

    for (let index = 1; index <= 10; index += 1) {
      await expect(page.getByText(`Вопрос ${index} из 10`)).toBeVisible();
      await answerCurrentQuestion(page);

      if (index < 10) {
        await page.getByRole("button", { name: "Следующий вопрос" }).click();
      }
    }

    await page.getByRole("button", { name: "Показать результат" }).click();
    await expect(page).toHaveURL(/\/attempts\/[^/]+\/result$/);
    await expect(page.getByRole("heading", { name: "Тренировка завершена" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Сохранить результаты" })).toBeVisible();

    // «Мои результаты» для гостя — мягкое приглашение, а не вход.
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Мои результаты" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Сохранить результаты" }).first()).toBeVisible();

    // Регистрация в том же браузере: cookie гостя не теряется.
    const email = await registerAndVerify(page, "guest-merge");
    await login(page, email);
    await expect(page).toHaveURL(/\/account$/);

    // Merge: завершённая гостевая тренировка видна в истории аккаунта.
    await expect(page.getByRole("heading", { name: "Итоги" })).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Последние тренировки" })
        .getByRole("link", { name: TOPIC_TITLE }),
    ).toBeVisible();

    // После успешного переноса cookie гостя удалена, гость больше не нужен.
    const cookies = await page.context().cookies();
    expect(cookies.find((cookie) => cookie.name === "quiz_guest_id")).toBeUndefined();
  });
});
