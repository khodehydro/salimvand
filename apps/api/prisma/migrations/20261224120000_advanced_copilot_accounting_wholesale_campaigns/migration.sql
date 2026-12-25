-- Additive migration: AI Copilot SEO/Wholesale fields, Stocktake sessions,
-- Installment / Credit (دفتر دکی), Wholesale / Mechanic Partner Portal,
-- Targeted SMS Campaigns & Timed Flash Sales.

-- 1) Extend products & customers with additive optional columns
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "wholesalePrice" BIGINT;

ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "creditLimit" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "isWholesalePartner" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "partnerDiscountPercent" INTEGER NOT NULL DEFAULT 0;

-- 2) Stocktake sessions & items (انبارگردانی با بارکد موبایل)
CREATE TABLE IF NOT EXISTS "stocktake_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" VARCHAR(150) NOT NULL,
    "scopeType" VARCHAR(30) NOT NULL DEFAULT 'all',
    "scopeId" UUID,
    "scopeLabel" VARCHAR(150),
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "notes" TEXT,
    "startedById" UUID,
    "completedById" UUID,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stocktake_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "stocktake_sessions_status_startedAt_idx" ON "stocktake_sessions"("status", "startedAt" DESC);

CREATE TABLE IF NOT EXISTS "stocktake_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sessionId" UUID NOT NULL,
    "inventoryItemId" UUID NOT NULL,
    "expectedQty" INTEGER NOT NULL DEFAULT 0,
    "countedQty" INTEGER NOT NULL DEFAULT 0,
    "variance" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(255),
    "countedById" UUID,
    "scannedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stocktake_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "stocktake_items_sessionId_inventoryItemId_key" ON "stocktake_items"("sessionId", "inventoryItemId");
CREATE INDEX IF NOT EXISTS "stocktake_items_sessionId_variance_idx" ON "stocktake_items"("sessionId", "variance");
DO $$ BEGIN
  ALTER TABLE "stocktake_items" ADD CONSTRAINT "stocktake_items_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "stocktake_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3) Customer Installment / Credit plans (اقساط و دفتر دکی)
CREATE TABLE IF NOT EXISTS "customer_installment_plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customerId" UUID NOT NULL,
    "invoiceId" UUID,
    "title" VARCHAR(150) NOT NULL,
    "totalAmount" BIGINT NOT NULL,
    "downPayment" BIGINT NOT NULL DEFAULT 0,
    "installmentCount" INTEGER NOT NULL DEFAULT 1,
    "intervalDays" INTEGER NOT NULL DEFAULT 30,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "notes" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_installment_plans_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "customer_installment_plans_customerId_status_idx" ON "customer_installment_plans"("customerId", "status");
DO $$ BEGIN
  ALTER TABLE "customer_installment_plans" ADD CONSTRAINT "customer_installment_plans_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "customer_installments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "planId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL,
    "paidAmount" BIGINT NOT NULL DEFAULT 0,
    "dueDate" DATE NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "paidAt" TIMESTAMPTZ(6),
    "remindedAt" TIMESTAMPTZ(6),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_installments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "customer_installments_dueDate_status_idx" ON "customer_installments"("dueDate", "status");
CREATE INDEX IF NOT EXISTS "customer_installments_planId_sequence_idx" ON "customer_installments"("planId", "sequence");
DO $$ BEGIN
  ALTER TABLE "customer_installments" ADD CONSTRAINT "customer_installments_planId_fkey" FOREIGN KEY ("planId") REFERENCES "customer_installment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4) Wholesale / Mechanic Partner Portal (باشگاه تعمیرکاران و همکاران)
CREATE TABLE IF NOT EXISTS "wholesale_partners" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customerId" UUID,
    "name" VARCHAR(150) NOT NULL,
    "shopName" VARCHAR(150),
    "mobile" VARCHAR(20) NOT NULL,
    "portalCode" VARCHAR(30) NOT NULL,
    "discountPercent" INTEGER NOT NULL DEFAULT 0,
    "creditLimit" BIGINT NOT NULL DEFAULT 0,
    "address" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wholesale_partners_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_partners_customerId_key" ON "wholesale_partners"("customerId");
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_partners_mobile_key" ON "wholesale_partners"("mobile");
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_partners_portalCode_key" ON "wholesale_partners"("portalCode");
CREATE INDEX IF NOT EXISTS "wholesale_partners_isActive_idx" ON "wholesale_partners"("isActive");
DO $$ BEGIN
  ALTER TABLE "wholesale_partners" ADD CONSTRAINT "wholesale_partners_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "partner_price_overrides" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "partnerId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "wholesalePrice" BIGINT NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_price_overrides_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "partner_price_overrides_partnerId_productId_key" ON "partner_price_overrides"("partnerId", "productId");
CREATE INDEX IF NOT EXISTS "partner_price_overrides_productId_idx" ON "partner_price_overrides"("productId");
DO $$ BEGIN
  ALTER TABLE "partner_price_overrides" ADD CONSTRAINT "partner_price_overrides_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "wholesale_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "partner_price_overrides" ADD CONSTRAINT "partner_price_overrides_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "wholesale_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" VARCHAR(30) NOT NULL,
    "partnerId" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "subtotal" BIGINT NOT NULL DEFAULT 0,
    "discount" BIGINT NOT NULL DEFAULT 0,
    "total" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "invoiceId" UUID,
    "invoiceNumber" VARCHAR(30),
    "customerNote" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wholesale_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_orders_number_key" ON "wholesale_orders"("number");
CREATE INDEX IF NOT EXISTS "wholesale_orders_partnerId_createdAt_idx" ON "wholesale_orders"("partnerId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "wholesale_orders_status_createdAt_idx" ON "wholesale_orders"("status", "createdAt" DESC);
DO $$ BEGIN
  ALTER TABLE "wholesale_orders" ADD CONSTRAINT "wholesale_orders_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "wholesale_partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "wholesale_order_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "orderId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "inventoryItemId" UUID,
    "productName" VARCHAR(200) NOT NULL,
    "brandName" VARCHAR(100),
    "quantity" INTEGER NOT NULL,
    "unitPrice" BIGINT NOT NULL,
    "lineTotal" BIGINT NOT NULL,

    CONSTRAINT "wholesale_order_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "wholesale_order_items_orderId_idx" ON "wholesale_order_items"("orderId");
DO $$ BEGIN
  ALTER TABLE "wholesale_order_items" ADD CONSTRAINT "wholesale_order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "wholesale_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5) Targeted SMS Campaigns (کمپین‌های پیامکی هدفمند)
CREATE TABLE IF NOT EXISTS "sms_campaigns" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" VARCHAR(150) NOT NULL,
    "segmentType" VARCHAR(30) NOT NULL DEFAULT 'all',
    "segmentFilter" JSONB,
    "message" VARCHAR(1000) NOT NULL,
    "recipientCount" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'completed',
    "createdById" UUID,
    "sentAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_campaigns_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "sms_campaigns_createdAt_idx" ON "sms_campaigns"("createdAt" DESC);

-- 6) Timed Flash Sales (کمپین حراج و تخفیف زمان‌دار)
CREATE TABLE IF NOT EXISTS "flash_sale_campaigns" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "startsAt" TIMESTAMPTZ(6) NOT NULL,
    "endsAt" TIMESTAMPTZ(6) NOT NULL,
    "discountPercent" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notifyTelegram" BOOLEAN NOT NULL DEFAULT false,
    "notifyBale" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "flash_sale_campaigns_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "flash_sale_campaigns_slug_key" ON "flash_sale_campaigns"("slug");
CREATE INDEX IF NOT EXISTS "flash_sale_campaigns_isActive_startsAt_endsAt_idx" ON "flash_sale_campaigns"("isActive", "startsAt", "endsAt");

CREATE TABLE IF NOT EXISTS "flash_sale_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "campaignId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "discountPercent" INTEGER,
    "specialPrice" BIGINT,

    CONSTRAINT "flash_sale_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "flash_sale_items_campaignId_productId_key" ON "flash_sale_items"("campaignId", "productId");
CREATE INDEX IF NOT EXISTS "flash_sale_items_productId_idx" ON "flash_sale_items"("productId");
DO $$ BEGIN
  ALTER TABLE "flash_sale_items" ADD CONSTRAINT "flash_sale_items_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "flash_sale_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "flash_sale_items" ADD CONSTRAINT "flash_sale_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
