import { cookies } from "next/headers";

import { authConfig } from "@/lib/auth/authConfig";
import { signSession, verifySession } from "@/lib/auth/session";
import { env } from "@/lib/env";

/**
 * Подписанная cookie гостя (GST-01, §6.7 ТЗ).
 *
 * Отдельная от сессии: гость может пройти тест без входа, а после
 * регистрации или входа его прогресс переносится на аккаунт (GST-02).
 * Значение — `<guestUserId>:0.<hmac>`; формат и подпись те же, что у сессии,
 * поэтому подделать идентификатор нельзя.
 */

export const GUEST_COOKIE = "quiz_guest_id";

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: authConfig.cookieSecure,
    path: "/",
    maxAge: authConfig.guest.cookieTtlDays * 24 * 60 * 60,
  };
}

export async function setGuestCookie(guestId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(GUEST_COOKIE, signSession(guestId, 0, env.AUTH_SECRET), cookieOptions());
}

export async function clearGuestCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(GUEST_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
}

/** Читает и проверяет подпись cookie. Возвращает идентификатор гостя или null. */
export async function readGuestId(): Promise<string | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(GUEST_COOKIE)?.value;
  const verified = verifySession(raw, env.AUTH_SECRET);
  return verified?.userId ?? null;
}
