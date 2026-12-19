import { readGuestId } from "@/lib/auth/guestCookie";
import { readSession } from "@/lib/auth/cookieStore";
import { prisma } from "@/lib/db";
import type { UserRole } from "@/lib/generated/prisma/enums";

/**
 * Серверное чтение текущего пользователя для server components и API.
 *
 * Две проверки: подпись cookie (session.ts) и актуальный `sessionEpoch` в БД.
 * После смены пароля, сброса или «выйти на всех устройствах» epoch растёт,
 * и все ранее выданные cookie перестают действовать.
 *
 * Если сессии нет, но есть подписанная cookie гостя (GST-01), возвращается
 * гостевой пользователь с `isGuest=true`. Гость создаётся только в обработчиках
 * запросов, поэтому чтение здесь ничего не пишет в БД и cookie.
 *
 * Ошибки БД наружу не пробрасываются: для шапки и страниц «гость» —
 * безопасное состояние. API-роуты, которым нужен явный 503, проверяют
 * сессию сами через readSession + prisma.
 */
export type CurrentUser = {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  emailVerified: boolean;
  isGuest: boolean;
  timezone: string;
  sessionEpoch: number;
};

export type UserRowForCurrent = {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  emailVerifiedAt: Date | null;
  isGuest: boolean;
  timezone: string;
  sessionEpoch: number;
};

export function toCurrentUser(user: UserRowForCurrent): CurrentUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
    isGuest: user.isGuest,
    timezone: user.timezone,
    sessionEpoch: user.sessionEpoch,
  };
}

const userSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  emailVerifiedAt: true,
  isGuest: true,
  timezone: true,
  sessionEpoch: true,
  deletedAt: true,
} as const;

/**
 * Версия без перехвата ошибок БД: для API-роутов, где недоступность базы
 * должна вернуть 503, а не маскироваться под «гость/не вошёл».
 */
export async function getCurrentUserStrict(): Promise<CurrentUser | null> {
  const session = await readSession();

  if (session) {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: userSelect,
    });
    if (!user || user.deletedAt !== null) return null;
    if (user.sessionEpoch !== session.epoch) return null;
    return toCurrentUser(user);
  }

  const guestId = await readGuestId();
  if (!guestId) return null;

  const guest = await prisma.user.findUnique({ where: { id: guestId }, select: userSelect });
  if (!guest || guest.deletedAt !== null || !guest.isGuest) return null;
  return toCurrentUser(guest);
}

/**
 * Безопасное чтение для страниц и шапки: при недоступной БД возвращает null.
 * API-роутам нужен `getCurrentUserStrict` (см. `requireApiUser`).
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await getCurrentUserStrict();
  } catch {
    return null;
  }
}
