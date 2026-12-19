import { rejectCrossOrigin, requireApiUser } from "@/lib/auth/api";
import { attemptErrorResponse } from "@/lib/attempts/http";
import { finishAttempt } from "@/lib/attempts/service";
import { ok } from "@/lib/http/json";
import { getRequestId } from "@/lib/http/requestId";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/** POST /api/v1/attempts/[id]/finish — завершить попытку и получить разбор. */
export async function POST(request: Request, context: RouteContext) {
  const requestId = getRequestId(request);

  const originError = rejectCrossOrigin(request, requestId);
  if (originError) return originError;

  const auth = await requireApiUser(requestId, "attempts.finish");
  if (!auth.ok) return auth.response;
  const user = auth.user;

  try {
    const { id } = await context.params;
    const result = await finishAttempt(id, user.id);
    return ok({ result }, { requestId });
  } catch (error) {
    return attemptErrorResponse(error, requestId);
  }
}
