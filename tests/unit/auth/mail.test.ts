import { describe, expect, it } from "vitest";

import { buildChangeEmailEmail, buildEmailChangeNotice } from "@/lib/auth/mail";

/**
 * Письма смены почты (ACC-02): ссылка ведёт на подтверждение нового адреса,
 * а уведомление на старый адрес не содержит токена.
 */
describe("buildChangeEmailEmail", () => {
  const message = buildChangeEmailEmail({ to: "new@example.com", token: "abc+/=" });

  it("адресовано новому адресу и помечено типом change_email", () => {
    expect(message.to).toBe("new@example.com");
    expect(message.type).toBe("change_email");
    expect(message.subject).toContain("Подтвердите новый адрес");
  });

  it("содержит ссылку подтверждения с закодированным токеном", () => {
    expect(message.text).toContain("/confirm-email-change?token=abc%2B%2F%3D");
    expect(message.html).toContain("/confirm-email-change?token=abc%2B%2F%3D");
  });

  it("объясняет, что старая почта работает до подтверждения", () => {
    expect(message.text).toContain("вход остаётся по старой почте");
  });
});

describe("buildEmailChangeNotice", () => {
  const message = buildEmailChangeNotice({
    to: "old@example.com",
    newEmail: "new@example.com",
  });

  it("адресовано старому адресу и помечено типом email_change_notice", () => {
    expect(message.to).toBe("old@example.com");
    expect(message.type).toBe("email_change_notice");
  });

  it("называет новый адрес, но не содержит токена и ссылки подтверждения", () => {
    expect(message.text).toContain("new@example.com");
    expect(message.text).not.toContain("/confirm-email-change");
    expect(message.html).not.toContain("/confirm-email-change");
  });

  it("подсказывает, что делать при чужом запросе", () => {
    expect(message.text).toContain("смените пароль");
  });

  it("экранирует новый адрес в HTML-письме", () => {
    const unsafe = buildEmailChangeNotice({
      to: "old@example.com",
      newEmail: '"><script>alert(1)</script>@example.com',
    });
    expect(unsafe.html).not.toContain("<script>");
    expect(unsafe.html).toContain("&lt;script&gt;");
  });
});
