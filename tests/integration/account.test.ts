import { describe, expect, it } from "vitest";

import { loadAccountExportSource } from "@/lib/account/data";
import { anonymizeAccount } from "@/lib/account/deletion";
import { attemptsToCsv, buildAccountExport } from "@/lib/account/export";
import { prisma } from "@/lib/db";
import { ConsentType, EmailTokenType, IdentityProvider } from "@/lib/generated/prisma/enums";

import { completeFixtureTraining } from "./helpers/attempts";
import { registerIntegrationFixture } from "./helpers/fixtures";

const fixture = registerIntegrationFixture();

describe("интеграция: экспорт и анонимизация аккаунта", () => {
  it("экспортирует данные без пароля, а при удалении обезличивает ПДн и сохраняет агрегаты", async () => {
    const user = await fixture.createUser();
    const content = await fixture.createContent(10);
    const topic = content.topics[0]!;
    const result = await completeFixtureTraining(user.id, content, 8);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        role: "EDITOR",
        avatarUrl: "https://example.com/avatar.png",
        lastLoginAt: new Date(),
        failedLoginCount: 2,
        lockedUntil: new Date(Date.now() + 60_000),
      },
    });
    await prisma.authIdentity.create({
      data: {
        userId: user.id,
        provider: IdentityProvider.EMAIL,
        providerAccountId: fixture.unique("identity"),
        email: user.email,
      },
    });
    await prisma.emailToken.create({
      data: {
        userId: user.id,
        type: EmailTokenType.VERIFY_EMAIL,
        tokenHash: fixture.unique("token"),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        requestedIp: "203.0.113.10",
      },
    });
    await prisma.consent.create({
      data: {
        userId: user.id,
        type: ConsentType.PRIVACY,
        version: "2026-11-09",
        accepted: true,
        ip: "203.0.113.10",
        userAgent: "IntegrationTest/1.0",
      },
    });

    expect(await prisma.topicAffinity.count({ where: { userId: user.id } })).toBeGreaterThan(0);

    const source = await loadAccountExportSource(user.id);
    expect(source).not.toBeNull();
    expect(source!.profile.email).toBe(user.email);
    expect(source!.profile.name).toBe("Интеграционный тест");
    expect(source!.consents).toHaveLength(1);
    expect(source!.consents[0]).toMatchObject({
      type: ConsentType.PRIVACY,
      ip: "203.0.113.10",
      userAgent: "IntegrationTest/1.0",
      accepted: true,
    });
    expect(source!.attempts).toHaveLength(1);
    expect(source!.attempts[0]!.id).toBe(result.id);
    expect(source!.attempts[0]!.answers).toHaveLength(10);
    expect(source!.attempts[0]!.correctCount).toBe(8);
    expect(source!.stats?.xp).toBe(result.xpEarned);
    expect(source!.questionProgress).toHaveLength(10);
    expect(source!.topicProgress).toHaveLength(1);
    expect(source!.topicAffinities.length).toBeGreaterThan(0);

    const exported = buildAccountExport(source!, new Date("2026-06-01T00:00:00.000Z"));
    expect(exported.format).toBe("testy-account-export");
    expect(exported.version).toBe(2);
    expect(exported.profile.email).toBe(user.email);
    expect(exported.attempts).toHaveLength(1);
    expect(exported.attempts[0]!.answers).toHaveLength(10);
    expect(exported.stats?.xp).toBe(result.xpEarned);

    // Пароль и его хеш не попадают в выгрузку ни в каком виде.
    const serialized = JSON.stringify(exported);
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("integration-test-password-hash");

    const csv = attemptsToCsv(exported.attempts, user.timezone);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(topic.title);
    expect(csv).toContain("Тренировка");
    expect(csv).toContain("Завершена");

    await anonymizeAccount(user.id);

    const deleted = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(deleted.email).toBe(`deleted-${user.id}@deleted.invalid`);
    expect(deleted.emailNormalized).toBe(`deleted-${user.id}@deleted.invalid`);
    expect(deleted.passwordHash).toBeNull();
    expect(deleted.name).toBeNull();
    expect(deleted.avatarUrl).toBeNull();
    expect(deleted.emailVerifiedAt).toBeNull();
    expect(deleted.role).toBe("USER");
    expect(deleted.topicPersonalization).toBe(false);
    expect(deleted.lastLoginAt).toBeNull();
    expect(deleted.failedLoginCount).toBe(0);
    expect(deleted.lockedUntil).toBeNull();
    expect(deleted.sessionEpoch).toBe(1);
    expect(deleted.deletedAt).not.toBeNull();

    expect(await prisma.authIdentity.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.emailToken.count({ where: { userId: user.id } })).toBe(0);
    expect(await prisma.topicAffinity.count({ where: { userId: user.id } })).toBe(0);

    const consents = await prisma.consent.findMany({ where: { userId: user.id } });
    expect(consents).toHaveLength(1);
    expect(consents[0]).toMatchObject({
      type: ConsentType.PRIVACY,
      accepted: true,
      ip: null,
      userAgent: null,
    });

    const audit = await prisma.auditLog.findFirst({
      where: { actorUserId: user.id, action: "account.deleted" },
    });
    expect(audit).not.toBeNull();
    expect(audit).toMatchObject({ entityType: "User", entityId: user.id });

    // Обезличенная история и агрегаты остаются на месте.
    expect(await prisma.attempt.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.questionProgress.count({ where: { userId: user.id } })).toBe(10);
    expect(await prisma.topicProgress.count({ where: { userId: user.id } })).toBe(1);
    const stats = await prisma.userStats.findUniqueOrThrow({ where: { userId: user.id } });
    expect(stats.xp).toBe(result.xpEarned);
    expect(stats.completedAttempts).toBe(1);
    expect(stats.totalAnswered).toBe(10);
    expect(stats.totalCorrect).toBe(8);

    // Удалённый аккаунт больше не выгружается, а исходный email освобождён.
    expect(await loadAccountExportSource(user.id)).toBeNull();
    const recreated = await fixture.createUser({ email: user.email });
    expect(recreated.email).toBe(user.email);
  });
});
