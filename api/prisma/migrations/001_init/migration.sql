-- CreateEnum
CREATE TYPE "Kind" AS ENUM ('GRANT', 'SPEND');

-- CreateEnum
CREATE TYPE "Outcome" AS ENUM ('POSTED', 'INSUFFICIENT', 'LIMIT');

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Entry" (
    "id" SERIAL NOT NULL,
    "accountId" TEXT NOT NULL,
    "key" UUID NOT NULL,
    "kind" "Kind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "note" VARCHAR(100) NOT NULL,
    "outcome" "Outcome" NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Entry_accountId_outcome_id_idx" ON "Entry"("accountId", "outcome", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Entry_accountId_key_key" ON "Entry"("accountId", "key");

-- AddForeignKey
ALTER TABLE "Entry" ADD CONSTRAINT "Entry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Account" ADD CHECK (balance BETWEEN 0 AND 1000000000);
ALTER TABLE "Entry" ADD CHECK (amount BETWEEN 1 AND 1000000000),
  ADD CHECK ("balanceAfter" BETWEEN 0 AND 1000000000);
