import { rateLimited, readJsonBody, rejectCrossOrigin } from "@/lib/auth/api";
import { checkAttemptStartRateLimit } from "@/lib/auth/rateLimit";
import { attemptErrorResponse } from "@/lib/attempts/http";
import { ATTEMPT_COUNTS, createAttempt } from "@/lib/attempts/service";
import { assertGuestAttemptAllowed, resolveAttemptUser } from "@/lib/guest/service";
import { ok, fail } from "@/lib/http/json";
import { getRequestId } from "@/lib/http/requestId";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createAttemptSchema = z.object({
  topicId: z.string().min(1).max(64).optional(),
  categoryId: z.string().min(1).max(64).optional(),
  quizId: z.string().min(1).max(64).optional(),
  count: z
    .union([
      z.literal(ATTEMPT_COUNTS[0]),
      z.literal(ATTEMPT_COUNTS[1]),
      z.literal(ATTEMPT_COUNTS[2]),
      z.literal(ATTEMPT_COUNTS[3]),
    ])
    .optional(),
  mode: z.enum(["TRAINING", "REVIEW"]).default("TRAINING"),
});

/**
 * POST /api/v1/attempts — начать тренировку по теме, разделу, выпуску или
 * повторение. Без сессии создаётся гость (GST-01) и проверяется лимит
 * `GUEST_ATTEMPTS_PER_24H`; прогресс гостя затем переносится при входе.
 */
export async function POST(request: Request) {
  const requestId = getRequestId(request);

  const originError = rejectCrossOrigin(request, requestId);
  if (originError) return originError;

  const bodyResult = await readJsonBody(request, requestId);
  if (!bodyResult.ok) return bodyResult.response;

  const parsed = createAttemptSchema.safeParse(bodyResult.body);
  if (!parsed.success) {
    return fail("validation_error", "Выберите тему, раздел, выпуск или количество вопросов.", {
      requestId,
      status: 400,
    });
  }

  const resolution = await resolveAttemptUser(request);
  if (resolution.status === "rate_limited") {
    return rateLimited(requestId, resolution.retryAfterSeconds);
  }

  const user = resolution.user;
  const rateLimit = checkAttemptStartRateLimit(user.id);
  if (rateLimit.limited) return rateLimited(requestId, rateLimit.retryAfterSeconds);

  try {
    await assertGuestAttemptAllowed(user);
    const result = await createAttempt(user.id, parsed.data);
    return ok(result, { requestId, status: 201 });
  } catch (error) {
    return attemptErrorResponse(error, requestId);
  }
}
