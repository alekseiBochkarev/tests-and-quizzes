import { expect, test } from "@playwright/test";

import {
  login,
  logout,
  readChangeEmailLink,
  readMailboxHtml,
  registerAndVerify,
  TEST_PASSWORD,
  uniqueEmail,
} from "./helpers";

/**
 * ACC-02: смена почты.
 *
 * Главная проверка — защита от захвата: запрос не меняет адрес сразу,
 * старый адрес продолжает работать до подтверждения, а после смены
 * вход возможен только по новому адресу.
 */
test.describe("Смена почты", () => {
  test("новый адрес подтверждается, старый работает до подтверждения", async ({ page }) => {
    const oldEmail = await registerAndVerify(page, "email-change");
    const newEmail = uniqueEmail("email-change-new");

    await login(page, oldEmail);
    await expect(page).toHaveURL(/\/account$/);

    await page.goto("/account/email");
    await expect(page.getByRole("heading", { name: "Смена почты" })).toBeVisible();

    await page.getByLabel("Новый адрес почты").fill(newEmail);
    await page.getByLabel("Текущий пароль", { exact: true }).fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Отправить письмо на новый адрес" }).click();

    await expect(page.getByText("Проверьте новую почту", { exact: false })).toBeVisible();

    const mailbox = await readMailboxHtml(page);
    expect(mailbox).toContain(newEmail);
    expect(mailbox).toContain("Запрошена смена почты");

    const confirmPath = await readChangeEmailLink(page, newEmail);

    // До подтверждения старый адрес остаётся рабочим.
    await logout(page);
    await login(page, oldEmail);
    await expect(page).toHaveURL(/\/account$/);

    await page.goto(confirmPath);
    await expect(page.getByRole("heading", { name: "Подтверждение нового адреса" })).toBeVisible();
    await page.getByRole("button", { name: "Подтвердить новый адрес" }).click();

    await expect(page).toHaveURL(/\/account\?emailChanged=1$/);
    await expect(page.getByText("Почта изменена", { exact: true })).toBeVisible();
    await expect(page.getByText(newEmail, { exact: false }).first()).toBeVisible();

    // После смены вход — только по новому адресу.
    await logout(page);
    await login(page, newEmail);
    await expect(page).toHaveURL(/\/account$/);

    await logout(page);
    await login(page, oldEmail);
    await expect(page.getByText("Не удалось войти", { exact: false }).first()).toBeVisible();
  });

  test("занятый адрес нельзя запросить для смены", async ({ page }) => {
    const ownerEmail = await registerAndVerify(page, "email-taken-a");
    const busyEmail = await registerAndVerify(page, "email-taken-b");

    await login(page, ownerEmail);
    await expect(page).toHaveURL(/\/account$/);

    await page.goto("/account/email");
    await page.getByLabel("Новый адрес почты").fill(busyEmail);
    await page.getByLabel("Текущий пароль", { exact: true }).fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Отправить письмо на новый адрес" }).click();

    await expect(page.getByText("Этот адрес уже занят", { exact: false })).toBeVisible();
    await expect(page.getByText("Проверьте новую почту", { exact: false })).toHaveCount(0);
  });
});
