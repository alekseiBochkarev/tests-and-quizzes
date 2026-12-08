import {
  AUTH_MESSAGES,
  handleRouteError,
  isFormSubmission,
  isUniqueViolation,
  readForm,
  readJsonBody,
  redirectResponse,
  rejectCrossOrigin,
} from "@/lib/auth/api";
import { readSession, setSession } from "@/lib/auth/cookieStore";
import { formatValidationError, verifyEmailSchema } from "@/lib/auth/schemas";
import { lookupToken, TOKEN_CHANGE_EMAIL } from "@/lib/auth/tokens";
import { prisma } from "@/lib/db";
import { fail, ok } from "@/lib/http/json";
import { getRequestId } from "@/lib/http/requestId";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_TAKEN = "Этот адрес уже занят. Укажите другой адрес почты.";

class ChangeEmailRaceError extends Error {
  constructor() {
    super("change-email-token-race");
    this.name = "ChangeEmailRaceError";
  }
}

class EmailTakenError extends Error {
  constructor() {
    super("change-email-taken");
    this.name = "EmailTakenError";
  }
}

function errorRedirect(kind: "token_invalid" | "token_expired" | "email_taken"): string {
  return `/confirm-email-change?error=${kind}`;
}

/**
 * POST /api/v1/auth/confirm-email-change (ACC-02, AUTH-5).
 *
 * Расходует токен CHANGE_EMAIL и меняет адрес в одной транзакции:
 * User.email/emailNormalized/emailVerifiedAt, AuthIdentity(EMAIL), отметка
 * токена и запись в AuditLog. `sessionEpoch` растёт, поэтому остальные сессии
 * перестают действовать. Сессия браузера, который подтвердил смену,
 * сохраняется только если принадлежит тому же пользователю.
 */
export async function POST(request: Request) {
  const requestId = getRequestId(request);

  const originError = rejectCrossOrigin(request, requestId);
  if (originError) return originError;

  const isForm = isFormSubmission(request);

  let token: string;
  if (isForm) {
    const formResult = await readForm(request, requestId);
    if (!formResult.ok) return formResult.response;

    const parsed = verifyEmailSchema.safeParse({ token: formResult.body.token ?? "" });
    if (!parsed.success) {
      const validation = formatValidationError(parsed.error);
      return fail("validation_error", validation.message, {
        requestId,
        status: 400,
        details: { fields: validation.fields },
      });
    }
    token = parsed.data.token;
  } else {
    const bodyResult = await readJsonBody(request, requestId);
    if (!bodyResult.ok) return bodyResult.response;

    const parsed = verifyEmailSchema.safeParse(bodyResult.body);
    if (!parsed.success) {
      const validation = formatValidationError(parsed.error);
      return fail("validation_error", validation.message, {
        requestId,
        status: 400,
        details: { fields: validation.fields },
      });
    }
    token = parsed.data.token;
  }

  try {
    const lookup = await lookupToken(token, TOKEN_CHANGE_EMAIL);

    if (lookup.status === "invalid") {
      if (isForm) return redirectResponse(errorRedirect("token_invalid"), requestId);
      return fail("token_invalid", AUTH_MESSAGES.tokenInvalid, { requestId, status: 400 });
    }

    if (lookup.status === "expired") {
      if (isForm) return redirectResponse(errorRedirect("token_expired"), requestId);
      return fail("token_expired", AUTH_MESSAGES.tokenExpired, {
        requestId,
        status: 410,
      });
    }

    const newEmail = lookup.newEmail;
    if (!newEmail) {
      if (isForm) return redirectResponse(errorRedirect("token_invalid"), requestId);
      return fail("token_invalid", AUTH_MESSAGES.tokenInvalid, { requestId, status: 400 });
    }

    const now = new Date();
    const changed = await prisma
      .$transaction(async (tx) => {
        // Токен расходуем первым: гонка двух подтверждений закончится тем,
        // что второе увидит usedAt и откатится.
        const marked = await tx.emailToken.updateMany({
          where: { id: lookup.tokenId, usedAt: null },
          data: { usedAt: now },
        });
        if (marked.count !== 1) throw new ChangeEmailRaceError();

        const user = await tx.user.findUnique({
          where: { id: lookup.userId },
          select: { id: true, isGuest: true, deletedAt: true },
        });
        if (!user || user.isGuest || user.deletedAt !== null) return null;

        const taken = await tx.user.findUnique({
          where: { emailNormalized: newEmail },
          select: { id: true },
        });
        if (taken && taken.id !== user.id) throw new EmailTakenError();

        const updated = await tx.user.update({
          where: { id: user.id },
          data: {
            email: newEmail,
            emailNormalized: newEmail,
            emailVerifiedAt: now,
            sessionEpoch: { increment: 1 },
          },
          select: { id: true, sessionEpoch: true },
        });

        const identity = await tx.authIdentity.updateMany({
          where: { userId: user.id, provider: "EMAIL" },
          data: { providerAccountId: newEmail, email: newEmail, lastUsedAt: now },
        });

        // У гостя или старого аккаунта идентичности может не быть — создаём,
        // чтобы вход по новой почте работал так же, как после регистрации.
        if (identity.count === 0) {
          await tx.authIdentity.create({
            data: {
              userId: user.id,
              provider: "EMAIL",
              providerAccountId: newEmail,
              email: newEmail,
              lastUsedAt: now,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorUserId: user.id,
            action: "account.email_changed",
            entityType: "User",
            entityId: user.id,
          },
        });

        return { id: updated.id, sessionEpoch: updated.sessionEpoch };
      })
      .catch((error: unknown) => {
        if (error instanceof ChangeEmailRaceError) return "race" as const;
        if (error instanceof EmailTakenError || isUniqueViolation(error)) {
          return "taken" as const;
        }
        throw error;
      });

    if (changed === null || changed === "race") {
      if (isForm) return redirectResponse(errorRedirect("token_invalid"), requestId);
      return fail("token_invalid", AUTH_MESSAGES.tokenInvalid, { requestId, status: 400 });
    }

    if (changed === "taken") {
      if (isForm) return redirectResponse(errorRedirect("email_taken"), requestId);
      return fail("email_taken", EMAIL_TAKEN, {
        requestId,
        status: 409,
        details: { fields: { newEmail: EMAIL_TAKEN } },
      });
    }

    const session = await readSession();
    const sameUser = session !== null && session.userId === changed.id;

    if (sameUser) {
      await setSession(changed.id, changed.sessionEpoch);
      if (isForm) return redirectResponse("/account?emailChanged=1", requestId);
      return ok({ status: "changed", signedIn: true }, { requestId });
    }

    if (isForm) return redirectResponse("/login?emailChanged=1", requestId);
    return ok({ status: "changed", signedIn: false }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId, "auth/confirm-email-change");
  }
}
