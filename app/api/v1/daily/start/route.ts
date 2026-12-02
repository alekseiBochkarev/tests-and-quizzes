import { rateLimited, rejectCrossOrigin } from "@/lib/auth/api";
import { checkAttemptStartRateLimit } from "@/lib/auth/rateLimit";
import { attemptErrorResponse } from "@/lib/attempts/http";
import { getDailyStatus, startDailyAttempt } from "@/lib/daily/service";
import { assertGuestAttemptAllowed, resolveAttemptUser } from "@/lib/guest/service";
import { ok } from "@/lib/http/json";
import { getRequestId } from "@/lib/http/requestId";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/v1/daily/start — начать «Тест дня» или вернуть сегодняшнюю попытку.
 * Гость может пройти тест дня, но он входит в общий лимит гостя; повторный
 * запрос в тот же день лимит не тратит.
 */
export async function POST(request: Request) {
  const requestId = getRequestId(request);

  const originError = rejectCrossOrigin(request, requestId);
  if (originError) return originError;

  const resolution = await resolveAttemptUser(request);
  if (resolution.status === "rate_limited") {
    return rateLimited(requestId, resolution.retryAfterSeconds);
  }

  const user = resolution.user;
  const rateLimit = checkAttemptStartRateLimit(user.id);
  if (rateLimit.limited) return rateLimited(requestId, rateLimit.retryAfterSeconds);

  try {
    if (user.isGuest) {
      const today = await getDailyStatus(user.id);
      if (today.status === "available") {
        await assertGuestAttemptAllowed(user);
      }
    }

    const result = await startDailyAttempt(user.id);
    return ok(result, { requestId });
  } catch (error) {
    return attemptErrorResponse(error, requestId);
  }
}
