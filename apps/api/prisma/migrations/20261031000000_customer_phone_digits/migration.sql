-- AlterTable: add with a temporary default so existing rows can be backfilled
ALTER TABLE "Customer" ADD COLUMN "phoneDigits" TEXT NOT NULL DEFAULT '';
UPDATE "Customer" SET "phoneDigits" = regexp_replace("phone", '[^0-9]', '', 'g');
ALTER TABLE "Customer" ALTER COLUMN "phoneDigits" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "Customer_phoneDigits_idx" ON "Customer"("phoneDigits");
