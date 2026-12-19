import { randomUUID } from "node:crypto";

import { AttemptError } from "@/lib/attempts/service";
import { authConfig } from "@/lib/auth/authConfig";
import { getCurrentUser, toCurrentUser, type CurrentUser } from "@/lib/auth/currentUser";
import { clearGuestCookie, readGuestId, setGuestCookie } from "@/lib/auth/guestCookie";
import { checkGuestCreateRateLimit, clientIp } from "@/lib/auth/rateLimit";
import { prisma } from "@/lib/db";
import { guestLimitReached } from "@/lib/guest/rules";
import { pluralize } from "@/lib/ui/text";

/**
 * Гостевой режим (GST-01): создание и чтение анонимного пользователя.
 *
 * Гость — обычная строка `User` с `isGuest=true` и синтетическим адресом
 * `guest-<uuid>@guest.invalid`. Это позволяет переиспользовать попытки,
 * прогресс, баллы и серии без отдельной модели, а при регистрации или входе
 * перенести всё на аккаунт (GST-02).
 *
 * Письма гостю не отправляются, в публичные механики он не попадает.
 */

const GUEST_EMAIL_DOMAIN = "guest.invalid";

const guestUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  emailVerifiedAt: true,
  isGuest: true,
  timezone: true,
  sessionEpoch: true,
} as const;

export type AttemptUserResolution =
  { status: "ok"; user: CurrentUser } | { status: "rate_limited"; retryAfterSeconds: number };

/** Текст лимита. Склонение учитывает настраиваемое значение. */
export function guestLimitMessage(limit: number = authConfig.guest.attemptsPer24h): string {
  const tests = pluralize(limit, ["тест", "теста", "тестов"]);
  return `Без аккаунта доступно ${limit} ${tests} в сутки. Сохраните результаты, чтобы продолжать без ограничений.`;
}

async function findGuest(guestId: string): Promise<CurrentUser | null> {
  const guest = await prisma.user.findUnique({
    where: { id: guestId },
    select: { ...guestUserSelect, deletedAt: true },
  });

  if (!guest || guest.deletedAt !== null || !guest.isGuest) return null;
  return toCurrentUser(guest);
}

/**
 * Пользователь для старта тренировки: вошедший аккаунт, действующий гость
 * или новый гость. Создание ограничено по IP, cookie подписывается.
 */
export async function resolveAttemptUser(request: Request): Promise<AttemptUserResolution> {
  const current = await getCurrentUser();
  if (current) return { status: "ok", user: current };

  const existingId = await readGuestId();
  if (existingId) {
    const existing = await findGuest(existingId);
    if (existing) return { status: "ok", user: existing };
    // Cookie осталась от удалённого или уже перенесённого гостя.
    await clearGuestCookie();
  }

  const rateLimit = checkGuestCreateRateLimit(clientIp(request));
  if (rateLimit.limited) {
    return { status: "rate_limited", retryAfterSeconds: rateLimit.retryAfterSeconds };
  }

  const id = randomUUID();
  const email = `guest-${id}@${GUEST_EMAIL_DOMAIN}`;

  const created = await prisma.user.create({
    data: {
      email,
      emailNormalized: email,
      isGuest: true,
      timezone: "Europe/Moscow",
    },
    select: guestUserSelect,
  });

  await setGuestCookie(created.id);
  // Метрика без персональных данных: только факт создания гостя.
  console.info({ event: "guest_created" });
  return { status: "ok", user: toCurrentUser(created) };
}

/**
 * Лимит гостя: не больше N начатых тренировок за последние 24 часа.
 * Считаем по `Attempt.startedAt`, а не по счётчику в памяти: перезапуск
 * приложения не должен обнулять ограничение.
 */
export async function assertGuestAttemptAllowed(user: CurrentUser): Promise<void> {
  if (!user.isGuest) return;

  const limit = authConfig.guest.attemptsPer24h;
  if (limit <= 0) return;

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const count = await prisma.attempt.count({
    where: { userId: user.id, startedAt: { gte: since } },
  });

  if (guestLimitReached(count, limit)) {
    throw new AttemptError("guest_limit", 403, guestLimitMessage(limit));
  }
}
