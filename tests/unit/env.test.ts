import { describe, expect, it } from "vitest";

import { validateEnv } from "@/lib/env";

const MINIMAL = {
  DATABASE_URL: "postgresql://quiz:quiz@localhost:5432/quiz_test?schema=public",
  AUTH_SECRET: "unit-test-secret-0123456789-abcdefghijklmnop",
  APP_URL: "http://localhost:3000",
};

const PRODUCTION = {
  ...MINIMAL,
  APP_ENV: "production",
  APP_URL: "https://tests.example.org",
  MAIL_TRANSPORT: "smtp",
  SMTP_HOST: "smtp.example.org",
  MAIL_FROM: "Тесты <no-reply@tests.example.org>",
  LEGAL_OPERATOR_NAME: "ИП Иванова Мария Петровна",
  LEGAL_OPERATOR_ADDRESS: "г. Москва",
  LEGAL_CONTACT_EMAIL: "support@tests.example.org",
  LEGAL_TERMS_VERSION: "2026-12-19",
  LEGAL_PRIVACY_VERSION: "2026-12-19",
  LEGAL_COOKIES_VERSION: "2026-12-19",
};

describe("validateEnv", () => {
  it("применяет безопасные значения по умолчанию", () => {
    const env = validateEnv(MINIMAL);

    expect(env.APP_ENV).toBe("local");
    expect(env.AUTH_SESSION_TTL_DAYS).toBe(30);
    expect(env.AUTH_VERIFY_TOKEN_TTL_HOURS).toBe(24);
    expect(env.AUTH_RESET_TOKEN_TTL_HOURS).toBe(1);
    expect(env.AUTH_MAX_FAILED_ATTEMPTS).toBe(5);
    expect(env.AUTH_LOGIN_AFTER_VERIFY).toBe(false);
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.MAIL_TRANSPORT).toBe("log");
    expect(env.DATABASE_URL_TEST).toBeUndefined();
  });

  it("падает при отсутствии AUTH_SECRET и называет переменную", () => {
    expect(() =>
      validateEnv({ DATABASE_URL: MINIMAL.DATABASE_URL, APP_URL: MINIMAL.APP_URL }),
    ).toThrow(/AUTH_SECRET/);
  });

  it("падает при отсутствии DATABASE_URL и называет переменную", () => {
    expect(() =>
      validateEnv({ AUTH_SECRET: MINIMAL.AUTH_SECRET, APP_URL: MINIMAL.APP_URL }),
    ).toThrow(/DATABASE_URL/);
  });

  it("требует AUTH_SECRET не короче 32 символов", () => {
    expect(() => validateEnv({ ...MINIMAL, AUTH_SECRET: "short" })).toThrow(/AUTH_SECRET/);
  });

  it("проверяет формат DATABASE_URL", () => {
    expect(() => validateEnv({ ...MINIMAL, DATABASE_URL: "mysql://..." })).toThrow(/postgresql/);
  });

  it("проверяет APP_URL", () => {
    expect(() => validateEnv({ ...MINIMAL, APP_URL: "localhost" })).toThrow(/APP_URL/);
  });

  it("принимает DATABASE_URL_TEST для отдельной тестовой БД", () => {
    const env = validateEnv({
      ...MINIMAL,
      DATABASE_URL_TEST: "postgresql://quiz:quiz@localhost:5433/quiz_test?schema=public",
    });

    expect(env.DATABASE_URL_TEST).toContain("quiz_test");
  });

  it("запрещает MAIL_TRANSPORT=log при APP_ENV=production", () => {
    expect(() => validateEnv({ ...PRODUCTION, MAIL_TRANSPORT: "log" })).toThrow(
      /MAIL_TRANSPORT=log/,
    );
  });

  it("разрешает полный production-набор с smtp и утверждёнными документами", () => {
    const env = validateEnv(PRODUCTION);

    expect(env.APP_ENV).toBe("production");
    expect(env.MAIL_TRANSPORT).toBe("smtp");
    expect(env.LEGAL_CONTACT_EMAIL).toBe("support@tests.example.org");
    expect(env.LEGAL_TERMS_VERSION).toBe("2026-12-19");
  });

  it("запрещает черновики юридических документов в production", () => {
    expect(() => validateEnv({ ...PRODUCTION, LEGAL_PRIVACY_VERSION: "2026-12-19-draft" })).toThrow(
      /LEGAL_PRIVACY_VERSION.*draft/,
    );
  });

  it("запрещает тестовые контакты и заглушку оператора в production", () => {
    expect(() =>
      validateEnv({ ...PRODUCTION, LEGAL_CONTACT_EMAIL: "support@example.com" }),
    ).toThrow(/LEGAL_CONTACT_EMAIL/);
    expect(() =>
      validateEnv({ ...PRODUCTION, LEGAL_OPERATOR_NAME: "Владелец сайта «Тесты»" }),
    ).toThrow(/LEGAL_OPERATOR_NAME/);
  });

  it("запрещает шаблонные секреты и адреса из .env.production.example", () => {
    expect(() =>
      validateEnv({ ...PRODUCTION, AUTH_SECRET: "replace-me-with-32-bytes-of-base64" }),
    ).toThrow(/AUTH_SECRET/);
    expect(() =>
      validateEnv({ ...PRODUCTION, DATABASE_URL: `postgresql://quiz:${"0".repeat(48)}@db:5432/quiz` }),
    ).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ ...PRODUCTION, APP_URL: "https://example.ru" })).toThrow(/APP_URL/);
    expect(() => validateEnv({ ...PRODUCTION, APP_URL: "http://tests.example.org" })).toThrow(
      /APP_URL/,
    );
    expect(() => validateEnv({ ...PRODUCTION, SMTP_HOST: "smtp.your-provider.ru" })).toThrow(
      /SMTP_HOST/,
    );
    expect(() =>
      validateEnv({ ...PRODUCTION, MAIL_FROM: "Тесты <no-reply@your-domain.ru>" }),
    ).toThrow(/MAIL_FROM/);
  });

  it("запрещает заглушки реквизитов оператора в production", () => {
    expect(() =>
      validateEnv({ ...PRODUCTION, LEGAL_OPERATOR_NAME: "ИП Иванов Иван Иванович" }),
    ).toThrow(/LEGAL_OPERATOR_NAME/);
    expect(() =>
      validateEnv({ ...PRODUCTION, LEGAL_OPERATOR_ADDRESS: "Российская Федерация" }),
    ).toThrow(/LEGAL_OPERATOR_ADDRESS/);
    expect(() =>
      validateEnv({
        ...PRODUCTION,
        LEGAL_OPERATOR_ADDRESS: "Российская Федерация, 000000, г. Москва, ул. Примерная, д. 1",
      }),
    ).toThrow(/LEGAL_OPERATOR_ADDRESS/);
    expect(() =>
      validateEnv({ ...PRODUCTION, LEGAL_CONTACT_EMAIL: "user@example.org" }),
    ).toThrow(/LEGAL_CONTACT_EMAIL/);
  });

  it("требует SMTP_HOST при MAIL_TRANSPORT=smtp", () => {
    expect(() =>
      validateEnv({ ...MINIMAL, MAIL_TRANSPORT: "smtp" }),
    ).toThrow(/SMTP_HOST/);
  });

  it("проверяет формат LEGAL_CONTACT_EMAIL", () => {
    expect(() => validateEnv({ ...MINIMAL, LEGAL_CONTACT_EMAIL: "не-почта" })).toThrow(
      /LEGAL_CONTACT_EMAIL/,
    );
  });

  it("неизвестный APP_ENV — ошибка", () => {
    expect(() => validateEnv({ ...MINIMAL, APP_ENV: "staging" })).toThrow(/APP_ENV/);
  });

  it("парсит булевы флаги из строк", () => {
    const env = validateEnv({
      ...MINIMAL,
      AUTH_LOGIN_AFTER_VERIFY: "true",
      TRUST_PROXY: "true",
      SMTP_SECURE: "true",
    });

    expect(env.AUTH_LOGIN_AFTER_VERIFY).toBe(true);
    expect(env.TRUST_PROXY).toBe(true);
    expect(env.SMTP_SECURE).toBe(true);
  });

  it("TRUST_PROXY по умолчанию выключен, в том числе в production", () => {
    const env = validateEnv(PRODUCTION);

    expect(env.TRUST_PROXY).toBe(false);
  });
});
