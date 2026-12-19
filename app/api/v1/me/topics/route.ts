import { z } from "zod";

import { formatValidationError } from "@/lib/auth/schemas";
import {
  handleRouteError,
  readJsonBody,
  rejectCrossOrigin,
  requireApiUser,
} from "@/lib/auth/api";
import { fail, noContent, ok } from "@/lib/http/json";
import { getRequestId } from "@/lib/http/requestId";
import {
  getTopicAffinitySummary,
  resetTopicAffinities,
  setTopicPersonalization,
} from "@/lib/topics/personalization";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const topicsSchema = z.object({
  enabled: z.boolean(),
});

/** GET /api/v1/me/topics — вычисленные темы и настройка подбора. */
export async function GET(request: Request) {
  const requestId = getRequestId(request);
  const auth = await requireApiUser(requestId, "me.topics", "Нужно войти в аккаунт.");
  if (!auth.ok) return auth.response;
  const user = auth.user;

  try {
    return ok(await getTopicAffinitySummary(user.id), { requestId });
  } catch (error) {
    return handleRouteError(error, requestId, "me/topics");
  }
}

/** PATCH /api/v1/me/topics — включить или выключить подбор тем. */
export async function PATCH(request: Request) {
  const requestId = getRequestId(request);

  const originError = rejectCrossOrigin(request, requestId);
  if (originError) return originError;

  const auth = await requireApiUser(requestId, "me.topics", "Нужно войти в аккаунт.");
  if (!auth.ok) return auth.response;
  const user = auth.user;

  const bodyResult = await readJsonBody(request, requestId);
  if (!bodyResult.ok) return bodyResult.response;

  const parsed = topicsSchema.safeParse(bodyResult.body);
  if (!parsed.success) {
    const validation = formatValidationError(parsed.error);
    return fail("validation_error", validation.message, {
      requestId,
      status: 400,
      details: { fields: validation.fields },
    });
  }

  try {
    await setTopicPersonalization(user.id, parsed.data.enabled);
    return ok(await getTopicAffinitySummary(user.id), { requestId });
  } catch (error) {
    return handleRouteError(error, requestId, "me/topics");
  }
}

/** DELETE /api/v1/me/topics — сбросить наблюдения. Тесты и результаты остаются. */
export async function DELETE(request: Request) {
  const requestId = getRequestId(request);

  const originError = rejectCrossOrigin(request, requestId);
  if (originError) return originError;

  const auth = await requireApiUser(requestId, "me.topics", "Нужно войти в аккаунт.");
  if (!auth.ok) return auth.response;
  const user = auth.user;

  try {
    await resetTopicAffinities(user.id);
    return noContent({ requestId });
  } catch (error) {
    return handleRouteError(error, requestId, "me/topics");
  }
}
