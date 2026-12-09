-- LRN-04: сброс наблюдений должен отсекать старые попытки.
ALTER TABLE "User" ADD COLUMN "affinityResetAt" TIMESTAMP(3);
