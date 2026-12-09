import { expect, test } from "@playwright/test";

import { login, registerAndVerify } from "./helpers";

/**
 * LRN-04: ручного выбора интересов нет.
 * Темы вычисляются, но ими можно управлять: отключить подбор и сбросить
 * наблюдения. Проверяем пустое состояние, тумблер, сброс и старый адрес.
 */
test.describe("Мои темы", () => {
  test("пустое состояние, тумблер подбора и сброс наблюдений", async ({ page }) => {
    const email = await registerAndVerify(page, "topics");
    await login(page, email);
    await expect(page).toHaveURL(/\/account$/);

    // Старая страница выбора интересов ведёт на «Мои темы».
    await page.goto("/interests");
    await expect(page).toHaveURL(/\/my-topics$/);
    await expect(page.getByRole("heading", { name: "Мои темы", exact: true })).toBeVisible();
    await expect(page.getByText("Пока наблюдений мало")).toBeVisible();

    const toggle = page.getByRole("checkbox", { name: /Подбирать темы/ });
    await expect(toggle).toBeChecked();

    await toggle.uncheck();
    await expect(page.getByText("Подбор выключен")).toBeVisible();

    await toggle.check();
    await expect(page.getByText("Подбор выключен")).toHaveCount(0);

    await page.getByRole("button", { name: "Сбросить наблюдения" }).click();
    await page.getByRole("button", { name: "Да, сбросить" }).click();
    await expect(page.getByText("Наблюдения сброшены")).toBeVisible();
  });

  test("после двух тестов тема появляется в «Моих темах»", async ({ page }) => {
    const email = await registerAndVerify(page, "affinity");
    await login(page, email);
    await expect(page).toHaveURL(/\/account$/);

    // Две завершённые тренировки по одной теме проходят порог показа.
    for (let run = 0; run < 2; run += 1) {
      await page.goto("/tests/history");
      await page.getByRole("button", { name: "Начать: 10 вопросов" }).click();
      await expect(page).toHaveURL(/\/attempts\/[^/]+$/);

      for (let index = 1; index <= 10; index += 1) {
        await expect(page.getByText(`Вопрос ${index} из 10`)).toBeVisible();
        await page.getByRole("radio").first().check();
        await page.getByRole("button", { name: "Ответить" }).click();
        if (index < 10) {
          await page.getByRole("button", { name: "Следующий вопрос" }).click();
        }
      }
      await page.getByRole("button", { name: "Показать результат" }).click();
      await expect(page.getByRole("heading", { name: "Тренировка завершена" })).toBeVisible();
    }

    await page.goto("/my-topics");
    await expect(page.getByRole("heading", { name: "Что мы заметили" })).toBeVisible();
    await expect(page.getByText("История", { exact: true })).toBeVisible();
  });
});
