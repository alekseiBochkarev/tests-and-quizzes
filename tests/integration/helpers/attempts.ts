import {
  answerQuestion,
  createAttempt,
  finishAttempt,
  getAttemptState,
  type AttemptResult,
} from "@/lib/attempts/service";
import { AttemptMode } from "@/lib/generated/prisma/enums";

import type { FixtureContent } from "./fixtures";

/**
 * Завершает тренировку на 10 вопросов по теме из фикстуры.
 *
 * Первые `correctQuestions` вопросов в порядке показа отвечаются верно,
 * остальные — неверно. Вопросы темы принадлежат фикстуре, поэтому правильные
 * варианты известны тесту и не берутся из клиентского состояния.
 */
export async function completeFixtureTraining(
  userId: string,
  content: FixtureContent,
  correctQuestions: number,
): Promise<AttemptResult> {
  const topic = content.topics[0];
  if (!topic) throw new Error("В фикстуре нет темы для тренировки.");

  const created = await createAttempt(userId, {
    topicId: topic.id,
    count: 10,
    mode: AttemptMode.TRAINING,
  });

  const fixtureQuestionById = new Map(content.questions.map((question) => [question.id, question]));
  const state = await getAttemptState(created.attemptId, userId);
  if (!state) throw new Error("Не удалось загрузить состояние созданной попытки.");

  for (const [index, question] of state.questions.entries()) {
    const fixtureQuestion = fixtureQuestionById.get(question.id);
    if (!fixtureQuestion) {
      throw new Error("В попытку попал вопрос вне фикстуры — проверьте изоляцию теста.");
    }

    await answerQuestion(created.attemptId, userId, {
      questionId: question.id,
      optionId:
        index < correctQuestions ? fixtureQuestion.correctOptionId : fixtureQuestion.wrongOptionId,
    });
  }

  return finishAttempt(created.attemptId, userId);
}
