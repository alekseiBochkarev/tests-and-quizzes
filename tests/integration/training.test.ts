import { describe, expect, it } from "vitest";

import {
  answerQuestion,
  AttemptError,
  createAttempt,
  finishAttempt,
  getAttemptState,
} from "@/lib/attempts/service";
import { prisma } from "@/lib/db";
import { AttemptMode, AttemptStatus } from "@/lib/generated/prisma/enums";
import { levelForXp } from "@/lib/progress/level";
import { xpForAnswer, xpForCompletion } from "@/lib/progress/stats";
import { getAccountData } from "@/lib/stats/service";

import { registerIntegrationFixture } from "./helpers/fixtures";

const fixture = registerIntegrationFixture();

describe("интеграция: тренировка и транзакции попытки", () => {
  it("проводит полный цикл: скрывает ответы до ответа, считает прогресс и идемпотентно завершается", async () => {
    const user = await fixture.createUser();
    const content = await fixture.createContent(10);
    const topic = content.topics[0]!;
    const [firstQuestion, secondQuestion] = content.questions;
    if (!firstQuestion || !secondQuestion) {
      throw new Error("Фикстура должна содержать не меньше двух вопросов.");
    }

    const created = await createAttempt(user.id, {
      topicId: topic.id,
      count: 10,
      mode: AttemptMode.TRAINING,
    });
    expect(created.questionCount).toBe(10);
    expect(created.mode).toBe("TRAINING");

    const initialState = await getAttemptState(created.attemptId, user.id);
    expect(initialState).not.toBeNull();
    expect(initialState!.status).toBe(AttemptStatus.IN_PROGRESS);
    expect(initialState!.answeredCount).toBe(0);
    expect(initialState!.correctCount).toBe(0);
    expect(initialState!.currentOrder).toBe(0);
    expect(initialState!.questions).toHaveLength(10);

    // До ответа клиент не должен получать ни правильный вариант, ни объяснение.
    for (const question of initialState!.questions) {
      expect(question.answered).toBe(false);
      expect(question.isCorrect).toBeNull();
      expect(question.correctOptionId).toBeNull();
      expect(question.explanation).toBeNull();
      expect(question.options).toHaveLength(4);
      expect(question.options).not.toContainEqual(
        expect.objectContaining({ isCorrect: expect.anything() }),
      );
    }

    const firstFeedback = await answerQuestion(created.attemptId, user.id, {
      questionId: firstQuestion.id,
      optionId: firstQuestion.correctOptionId,
    });
    expect(firstFeedback.isCorrect).toBe(true);
    expect(firstFeedback.alreadyAnswered).toBe(false);
    expect(firstFeedback.correctOptionId).toBe(firstQuestion.correctOptionId);
    expect(firstFeedback.explanation).toBe(firstQuestion.explanation);
    expect(firstFeedback.xpAwarded).toBe(xpForAnswer(true, false));
    expect(firstFeedback.answeredCount).toBe(1);
    expect(firstFeedback.correctCount).toBe(1);
    expect(firstFeedback.masteryLevel).toBeGreaterThan(0);

    // Повторная отправка того же вопроса не меняет выбор и не начисляет баллы дважды.
    const repeatedFeedback = await answerQuestion(created.attemptId, user.id, {
      questionId: firstQuestion.id,
      optionId: firstQuestion.wrongOptionId,
    });
    expect(repeatedFeedback.isCorrect).toBe(true);
    expect(repeatedFeedback.alreadyAnswered).toBe(true);
    expect(repeatedFeedback.correctOptionId).toBe(firstQuestion.correctOptionId);
    expect(repeatedFeedback.xpAwarded).toBe(firstFeedback.xpAwarded);
    expect(repeatedFeedback.answeredCount).toBe(1);
    expect(repeatedFeedback.correctCount).toBe(1);

    const firstAnswerRows = await prisma.attemptAnswer.findMany({
      where: { attemptId: created.attemptId, questionId: firstQuestion.id },
    });
    expect(firstAnswerRows).toHaveLength(1);
    expect(firstAnswerRows[0]!.selectedOptionId).toBe(firstQuestion.correctOptionId);
    expect(firstAnswerRows[0]!.answeredAt).not.toBeNull();

    const firstProgress = await prisma.questionProgress.findUniqueOrThrow({
      where: { userId_questionId: { userId: user.id, questionId: firstQuestion.id } },
    });
    expect(firstProgress.seenCount).toBe(1);
    expect(firstProgress.correctCount).toBe(1);
    expect(firstProgress.wrongCount).toBe(0);

    const statsAfterFirst = await prisma.userStats.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(statsAfterFirst.totalAnswered).toBe(1);
    expect(statsAfterFirst.totalCorrect).toBe(1);
    expect(statsAfterFirst.xp).toBe(firstFeedback.xpAwarded);

    const stateAfterFirst = await getAttemptState(created.attemptId, user.id);
    expect(stateAfterFirst).not.toBeNull();
    const firstUnanswered = stateAfterFirst!.questions.find((question) => !question.answered);
    expect(firstUnanswered).not.toBeUndefined();
    expect(stateAfterFirst!.currentOrder).toBe(firstUnanswered!.order);
    const answeredQuestionState = stateAfterFirst!.questions.find(
      (question) => question.id === firstQuestion.id,
    )!;
    expect(answeredQuestionState.answered).toBe(true);
    expect(answeredQuestionState.correctOptionId).toBe(firstQuestion.correctOptionId);
    expect(answeredQuestionState.explanation).toBe(firstQuestion.explanation);
    const unansweredQuestionState = stateAfterFirst!.questions.find(
      (question) => question.id === secondQuestion.id,
    )!;
    expect(unansweredQuestionState.answered).toBe(false);
    expect(unansweredQuestionState.correctOptionId).toBeNull();
    expect(unansweredQuestionState.explanation).toBeNull();

    // Неполную попытку завершить нельзя, и отклонение не меняет статистику.
    await expect(finishAttempt(created.attemptId, user.id)).rejects.toMatchObject({
      code: "attempt_incomplete",
      status: 409,
    });
    await expect(finishAttempt(created.attemptId, user.id)).rejects.toBeInstanceOf(AttemptError);
    const attemptAfterRejectedFinish = await prisma.attempt.findUniqueOrThrow({
      where: { id: created.attemptId },
    });
    expect(attemptAfterRejectedFinish.status).toBe(AttemptStatus.IN_PROGRESS);
    expect(attemptAfterRejectedFinish.finishedAt).toBeNull();
    expect(attemptAfterRejectedFinish.xpEarned).toBe(firstFeedback.xpAwarded);
    const statsAfterRejectedFinish = await prisma.userStats.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(statsAfterRejectedFinish.completedAttempts).toBe(0);
    expect(statsAfterRejectedFinish.xp).toBe(firstFeedback.xpAwarded);

    const secondFeedback = await answerQuestion(created.attemptId, user.id, {
      questionId: secondQuestion.id,
      optionId: secondQuestion.wrongOptionId,
    });
    expect(secondFeedback.isCorrect).toBe(false);
    expect(secondFeedback.correctOptionId).toBe(secondQuestion.correctOptionId);
    expect(secondFeedback.xpAwarded).toBe(xpForAnswer(false, false));

    const stateBeforeRest = await getAttemptState(created.attemptId, user.id);
    let answerXp = firstFeedback.xpAwarded + secondFeedback.xpAwarded;
    const fixtureQuestionById = new Map(
      content.questions.map((question) => [question.id, question]),
    );
    for (const question of stateBeforeRest!.questions) {
      if (question.answered) continue;
      const fixtureQuestion = fixtureQuestionById.get(question.id)!;
      const feedback = await answerQuestion(created.attemptId, user.id, {
        questionId: question.id,
        optionId: fixtureQuestion.correctOptionId,
      });
      expect(feedback.isCorrect).toBe(true);
      expect(feedback.xpAwarded).toBe(xpForAnswer(true, false));
      answerXp += feedback.xpAwarded;
    }

    const result = await finishAttempt(created.attemptId, user.id);
    const expectedXp = answerXp + xpForCompletion(false);
    expect(result.status).toBe(AttemptStatus.COMPLETED);
    expect(result.questionCount).toBe(10);
    expect(result.answeredCount).toBe(10);
    expect(result.correctCount).toBe(9);
    expect(result.percent).toBe(90);
    expect(result.xpEarned).toBe(expectedXp);
    expect(result.finishedAt).not.toBeNull();
    expect(result.durationSec).not.toBeNull();
    expect(result.mistakes).toHaveLength(1);
    expect(result.mistakes[0]!.questionId).toBe(secondQuestion.id);
    expect(result.mistakes[0]!.correctAnswer).toBe(
      secondQuestion.options.find((option) => option.id === secondQuestion.correctOptionId)!.text,
    );

    const statsAfterFinish = await prisma.userStats.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(statsAfterFinish.xp).toBe(expectedXp);
    expect(statsAfterFinish.level).toBe(levelForXp(expectedXp));
    expect(statsAfterFinish.totalAttempts).toBe(1);
    expect(statsAfterFinish.completedAttempts).toBe(1);
    expect(statsAfterFinish.totalAnswered).toBe(10);
    expect(statsAfterFinish.totalCorrect).toBe(9);
    expect(statsAfterFinish.bestAccuracy).toBeCloseTo(90);
    expect(statsAfterFinish.dailyStreak).toBe(1);
    expect(statsAfterFinish.longestStreak).toBe(1);
    expect(statsAfterFinish.lastActiveDate).not.toBeNull();

    const activity = await prisma.dailyActivity.findMany({ where: { userId: user.id } });
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({
      xp: expectedXp,
      attempts: 1,
      answered: 10,
      correct: 9,
    });

    const topicProgress = await prisma.topicProgress.findUniqueOrThrow({
      where: { userId_topicId: { userId: user.id, topicId: topic.id } },
    });
    expect(topicProgress.totalQuestions).toBe(10);
    expect(topicProgress.seenQuestions).toBe(10);
    expect(topicProgress.answeredCount).toBe(10);
    expect(topicProgress.correctCount).toBe(9);
    expect(topicProgress.masteredQuestions).toBe(0);
    expect(topicProgress.progress).toBeGreaterThan(0);
    expect(topicProgress.accuracy).toBeCloseTo(90);

    const accountData = await getAccountData(user.id);
    expect(accountData.overview.xp).toBe(expectedXp);
    expect(accountData.overview.completedAttempts).toBe(1);
    expect(accountData.overview.totalAnswered).toBe(10);
    expect(accountData.overview.totalCorrect).toBe(9);
    expect(accountData.overview.accuracy).toBe(90);
    expect(accountData.overview.bestAccuracy).toBe(90);
    expect(accountData.showAccuracy).toBe(true);
    expect(accountData.history).toHaveLength(1);
    expect(accountData.history[0]).toMatchObject({
      id: created.attemptId,
      title: topic.title,
      correctCount: 9,
      questionCount: 10,
      percent: 90,
    });
    const accountTopic = accountData.topics.find((item) => item.id === topic.id);
    expect(accountTopic).toMatchObject({
      seenQuestions: 10,
      totalQuestions: 10,
      accuracy: 90,
    });

    // Повторное и параллельное завершение не начисляют бонус за завершение ещё раз.
    const repeated = await finishAttempt(created.attemptId, user.id);
    expect(repeated.status).toBe(AttemptStatus.COMPLETED);
    expect(repeated.xpEarned).toBe(expectedXp);
    const [concurrentA, concurrentB] = await Promise.all([
      finishAttempt(created.attemptId, user.id),
      finishAttempt(created.attemptId, user.id),
    ]);
    expect(concurrentA.xpEarned).toBe(expectedXp);
    expect(concurrentB.xpEarned).toBe(expectedXp);

    const statsAfterRepeats = await prisma.userStats.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(statsAfterRepeats.xp).toBe(expectedXp);
    expect(statsAfterRepeats.completedAttempts).toBe(1);
    const activityAfterRepeats = await prisma.dailyActivity.findMany({
      where: { userId: user.id },
    });
    expect(activityAfterRepeats).toHaveLength(1);
    expect(activityAfterRepeats[0]).toMatchObject({
      xp: expectedXp,
      attempts: 1,
      answered: 10,
      correct: 9,
    });
  });

  it("сериализует параллельные ответы на один вопрос: засчитывается ровно один", async () => {
    const user = await fixture.createUser();
    const content = await fixture.createContent(10);
    const topic = content.topics[0]!;
    const question = content.questions[0]!;

    const created = await createAttempt(user.id, {
      topicId: topic.id,
      count: 10,
      mode: AttemptMode.TRAINING,
    });
    const state = await getAttemptState(created.attemptId, user.id);
    const questionInAttempt = state!.questions.find((item) => item.id === question.id);
    if (!questionInAttempt) {
      throw new Error("Вопрос фикстуры не попал в попытку.");
    }

    const feedbacks = await Promise.all([
      answerQuestion(created.attemptId, user.id, {
        questionId: question.id,
        optionId: question.correctOptionId,
      }),
      answerQuestion(created.attemptId, user.id, {
        questionId: question.id,
        optionId: question.wrongOptionId,
      }),
    ]);

    const fresh = feedbacks.filter((feedback) => !feedback.alreadyAnswered);
    const stored = feedbacks.filter((feedback) => feedback.alreadyAnswered);
    expect(fresh).toHaveLength(1);
    expect(stored).toHaveLength(1);
    expect(stored[0]!.isCorrect).toBe(fresh[0]!.isCorrect);
    expect(stored[0]!.correctOptionId).toBe(question.correctOptionId);
    expect(stored[0]!.xpAwarded).toBe(fresh[0]!.xpAwarded);

    const attempt = await prisma.attempt.findUniqueOrThrow({
      where: { id: created.attemptId },
      include: { answers: true },
    });
    expect(attempt.answeredCount).toBe(1);
    expect(attempt.correctCount).toBe(fresh[0]!.isCorrect ? 1 : 0);
    expect(attempt.xpEarned).toBe(fresh[0]!.xpAwarded);

    const answerRows = attempt.answers.filter((answer) => answer.questionId === question.id);
    expect(answerRows).toHaveLength(1);
    expect(answerRows[0]!.answeredAt).not.toBeNull();
    expect(answerRows[0]!.isCorrect).toBe(fresh[0]!.isCorrect);

    const progressRows = await prisma.questionProgress.findMany({
      where: { userId: user.id, questionId: question.id },
    });
    expect(progressRows).toHaveLength(1);
    expect(progressRows[0]!.seenCount).toBe(1);
    expect(progressRows[0]!.correctCount).toBe(fresh[0]!.isCorrect ? 1 : 0);
    expect(progressRows[0]!.wrongCount).toBe(fresh[0]!.isCorrect ? 0 : 1);

    const stats = await prisma.userStats.findUniqueOrThrow({ where: { userId: user.id } });
    expect(stats.totalAnswered).toBe(1);
    expect(stats.totalCorrect).toBe(fresh[0]!.isCorrect ? 1 : 0);
    expect(stats.xp).toBe(fresh[0]!.xpAwarded);

    const activity = await prisma.dailyActivity.findMany({ where: { userId: user.id } });
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({
      xp: fresh[0]!.xpAwarded,
      attempts: 0,
      answered: 1,
      correct: fresh[0]!.isCorrect ? 1 : 0,
    });
  });
});
