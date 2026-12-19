-- LRN-07: формат «Угадайте слово».
-- Новый тип вопроса, публичные настройки формата и секретный ответ.
ALTER TYPE "QuestionType" ADD VALUE 'GUESS_WORD';

ALTER TABLE "Question" ADD COLUMN "payload" JSONB;
ALTER TABLE "AttemptAnswer" ADD COLUMN "answerPayload" JSONB;

CREATE TABLE "QuestionAnswer" (
    "questionId" TEXT NOT NULL,
    "accepted" TEXT[] NOT NULL,
    "hints" TEXT[] NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuestionAnswer_pkey" PRIMARY KEY ("questionId")
);

ALTER TABLE "QuestionAnswer" ADD CONSTRAINT "QuestionAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
