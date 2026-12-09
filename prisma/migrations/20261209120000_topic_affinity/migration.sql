-- LRN-04: интересы вычисляются по занятиям, ручной выбор убран.

-- CreateTable
CREATE TABLE "TopicAffinity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "signalCount" INTEGER NOT NULL DEFAULT 0,
    "signals" JSONB NOT NULL DEFAULT '{}',
    "lastSignalAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TopicAffinity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TopicAffinity_userId_topicId_key" ON "TopicAffinity"("userId", "topicId");

-- CreateIndex
CREATE INDEX "TopicAffinity_userId_weight_idx" ON "TopicAffinity"("userId", "weight");

-- AddForeignKey
ALTER TABLE "TopicAffinity" ADD CONSTRAINT "TopicAffinity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TopicAffinity" ADD CONSTRAINT "TopicAffinity_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "User" ADD COLUMN "topicPersonalization" BOOLEAN NOT NULL DEFAULT true;

-- Ручной выбор интересов больше не нужен: наблюдения живут в TopicAffinity.
ALTER TABLE "User" DROP COLUMN "interestsSetAt";
DROP TABLE "UserInterest";
DROP TYPE "InterestSource";
