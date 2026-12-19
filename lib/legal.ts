/**
 * Юридические тексты (ACC-04).
 *
 * Сами тексты — в `app/legal/*`. Здесь только общие правила, по которым
 * страницы понимают, показывать ли пометку «Черновик»: в production версия
 * документа не может содержать `draft` (проверка в `lib/env.ts`), поэтому
 * пометка автоматически исчезает после утверждения текста и смены версии.
 */

export const LEGAL_DEFAULT_OPERATOR_NAME = "Владелец сайта «Тесты»";
export const LEGAL_DEFAULT_OPERATOR_ADDRESS = "Российская Федерация";
export const LEGAL_DEFAULT_CONTACT_EMAIL = "support@example.com";

export function isDraftLegalVersion(version: string): boolean {
  return /draft/i.test(version);
}
