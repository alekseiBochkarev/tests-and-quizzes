/**
 * План реальных выпусков темы.
 *
 * Модуль намеренно без импортов: его исполняет не только приложение, но и CLI
 * сборки выпусков (`scripts/build-releases.mjs`). Node стирает типы в `.ts`, но
 * не резолвит extensionless-импорты, поэтому границы размера выпуска живут
 * здесь, а `lib/quizzes/rules.ts` их реэкспортирует.
 */

/** Выпуск — 10–12 вопросов: меньше нельзя обещать, больше утомляет. */
export const QUIZ_MIN_QUESTIONS = 10;
export const QUIZ_MAX_QUESTIONS = 12;

/** Сколько выпусков собираем на тему. */
export const RELEASES_PER_TOPIC = 3;

/**
 * Шаг отбора по порядку партии. В партии шесть блоков по десять вопросов,
 * поэтому шаг 5 даёт по два вопроса из каждого блока: выпуск не проваливается
 * в одну тему внутри выпуска.
 */
export const RELEASE_STRIDE = 5;

/**
 * Делит вопросы темы на 2–3 выпуска по 10–12 вопросов.
 *
 * Индексы возвращаются в порядке источника, без пересечений между выпусками.
 * Основу выпуска задаёт шаг `RELEASE_STRIDE`, а если вопросов мало — добор из
 * неиспользованных, чтобы каждый выпуск дотянул до минимума. Лишние вопросы
 * остаются тренировкам.
 *
 * `total` — число доступных вопросов темы. Если их меньше 10, выпусков нет.
 */
export function buildReleaseIndexes(total: number): number[][] {
  if (!Number.isInteger(total) || total < QUIZ_MIN_QUESTIONS) return [];

  const releaseCount = Math.min(RELEASES_PER_TOPIC, Math.floor(total / QUIZ_MIN_QUESTIONS));
  const sizes: number[] = Array.from({ length: releaseCount }, () => QUIZ_MIN_QUESTIONS);

  // Сначала каждому выпуску — минимум, затем поровну добираем до максимума.
  let extra = Math.min(
    total - releaseCount * QUIZ_MIN_QUESTIONS,
    releaseCount * (QUIZ_MAX_QUESTIONS - QUIZ_MIN_QUESTIONS),
  );
  for (let index = 0; extra > 0; index = (index + 1) % releaseCount) {
    sizes[index] = (sizes[index] ?? QUIZ_MIN_QUESTIONS) + 1;
    extra -= 1;
  }

  const used = new Set<number>();
  const pickedByRelease = sizes.map((size, releaseIndex) => {
    const picked = new Set<number>();
    for (let index = releaseIndex; index < total && picked.size < size; index += RELEASE_STRIDE) {
      picked.add(index);
      used.add(index);
    }
    return picked;
  });

  // Добор: распределяем оставшиеся вопросы по кругу, чтобы они не сбивались в
  // начало списка и выпуски оставались разнообразными.
  let cursor = 0;
  for (let round = 0; round < QUIZ_MAX_QUESTIONS; round += 1) {
    for (let releaseIndex = 0; releaseIndex < pickedByRelease.length; releaseIndex += 1) {
      const picked = pickedByRelease[releaseIndex];
      const size = sizes[releaseIndex];
      if (!picked || size === undefined || picked.size >= size) continue;

      while (cursor < total && used.has(cursor)) cursor += 1;
      if (cursor >= total) break;

      picked.add(cursor);
      used.add(cursor);
      cursor += 1;
    }
  }

  return pickedByRelease.map((picked) => [...picked].sort((left, right) => left - right));
}
