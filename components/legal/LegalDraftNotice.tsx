import { Alert } from "@/components/ui/Alert";
import { isDraftLegalVersion } from "@/lib/legal";

/**
 * Пометка «Черновик» (ACC-04): показывается, только пока версия документа
 * содержит `draft`. В production такие версии запрещены валидацией env.
 */
export function LegalDraftNotice({ version }: { version: string }) {
  if (!isDraftLegalVersion(version)) return null;

  return (
    <Alert variant="neutral" title="Черновик">
      Текст документа проходит юридическую проверку. Версия документа сохраняется вместе с вашим
      согласием, поэтому при изменении редакции мы попросим согласие заново.
    </Alert>
  );
}
