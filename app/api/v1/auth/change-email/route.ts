import {
  AUTH_MESSAGES,
  handleRouteError,
  rateLimited,
  readJsonBody,
  rejectCrossOrigin,
} from "@/lib/auth/api";
import { readSession } from "@/lib/auth/cookieStore";
import { normalizeEmail } from "@/lib/auth/identity";
import { buildChangeEmailEmail, buildEmailChangeNotice, sendMail } from "@/lib/auth/mail";
import { verifyPassword } from "@/lib/auth/password";
import { checkChangeEmailRateLimit, clientIp } from "@/lib/auth/rateLimit";
import { changeEmailSchema, formatValidationError } from "@/lib/auth/schemas";
import { issueToken, TOKEN_CHANGE_EMAIL } from "@/lib/auth/tokens";
import { prisma } from "@/lib/db";
import { fail, ok } from "@/lib/http/json";
import { getRequestId } from "@/lib/http/requestId";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PASSWORD_MISMATCH = "Пароль не подошёл. Проверьте раскладку и попробуйте снова.";
const EMAIL_TAKEN = "Этот адрес уже занят. Укажите другой адрес почты.";

/**
 * POST /api/v1/auth/change-email (ACC-02, AUTH-5).
 *
 * Запрос ничего не меняет: на новый адрес уходит письмо со ссылкой, а на
 * старый — предупреждение. Смена происходит только после подтверждения,
 * поэтому чужой запрос не отнимает аккаунт. Текущий пароль обязателен:
 * одной открытой сессии для смены почты недостаточно.
 */
export async function POST(request: Request) {
  const requestId = getRequestId(request);

  const originError = rejectCrossOrigin(request, requestId);
  if (originError) return originError;

  const session = await readSession();
  if (!session) {
    return fail("unauthorized", AUTH_MESSAGES.unauthorized, { requestId, status: 401 });
  }

  const rateLimit = checkChangeEmailRateLimit(session.userId);
  if (rateLimit.limited) {
    return rateLimited(requestId, rateLimit.retryAfterSeconds);
  }

  const bodyResult = await readJsonBody(request, requestId);
  if (!bodyResult.ok) return bodyResult.response;

  const parsed = changeEmailSchema.safeParse(bodyResult.body);
  if (!parsed.success) {
    const validation = formatValidationError(parsed.error);
    return fail("validation_error", validation.message, {
      requestId,
      status: 400,
      details: { fields: validation.fields },
    });
  }

  const newEmail = normalizeEmail(parsed.data.newEmail);
  if (!newEmail) {
    return fail("validation_error", AUTH_MESSAGES.validation, {
      requestId,
      status: 400,
      details: { fields: { newEmail: "Проверьте адрес почты." } },
    });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        email: true,
        emailNormalized: true,
        passwordHash: true,
        sessionEpoch: true,
        isGuest: true,
        deletedAt: true,
      },
    });

    if (
      !user ||
      user.deletedAt !== null ||
      user.isGuest ||
      user.sessionEpoch !== session.epoch ||
      !user.passwordHash
    ) {
      return fail("unauthorized", AUTH_MESSAGES.unauthorized, { requestId, status: 401 });
    }

    if (!verifyPassword(parsed.data.password, user.passwordHash)) {
      return fail("invalid_credentials", PASSWORD_MISMATCH, {
        requestId,
        status: 401,
        details: { fields: { password: PASSWORD_MISMATCH } },
      });
    }

    if (newEmail === user.emailNormalized) {
      return fail("validation_error", AUTH_MESSAGES.validation, {
        requestId,
        status: 400,
        details: { fields: { newEmail: "Это уже ваш адрес почты." } },
      });
    }

    const existing = await prisma.user.findUnique({
      where: { emailNormalized: newEmail },
      select: { id: true },
    });

    if (existing) {
      return fail("validation_error", AUTH_MESSAGES.validation, {
        requestId,
        status: 400,
        details: { fields: { newEmail: EMAIL_TAKEN } },
      });
    }

    const { token } = await issueToken({
      userId: user.id,
      type: TOKEN_CHANGE_EMAIL,
      newEmail,
      requestIp: clientIp(request),
    });

    // Письма не должны ронять запрос: sendMail возвращает результат, не бросает.
    await sendMail(buildChangeEmailEmail({ to: newEmail, token }));
    await sendMail(buildEmailChangeNotice({ to: user.email, newEmail }));

    return ok({ status: "confirmation_sent" }, { requestId, status: 202 });
  } catch (error) {
    return handleRouteError(error, requestId, "auth/change-email");
  }
}
