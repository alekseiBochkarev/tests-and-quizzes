import { handleRouteError, requireApiUser } from "@/lib/auth/api";
import { ok } from "@/lib/http/json";
import { getRequestId } from "@/lib/http/requestId";
import { getAccountData } from "@/lib/stats/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/v1/me/stats — личная статистика, темы и история. */
export async function GET(request: Request) {
  const requestId = getRequestId(request);
  const auth = await requireApiUser(requestId, "me.stats", "Нужно войти в аккаунт.");
  if (!auth.ok) return auth.response;
  const user = auth.user;

  try {
    const data = await getAccountData(user.id);
    return ok(data, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId, "me/stats");
  }
}
