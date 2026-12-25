-- Keep an encrypted copy of the public short code so the admin can show the
-- link that was already sent instead of rotating it on every open.
ALTER TABLE "invoices" ADD COLUMN "publicShortCodeSealed" VARCHAR(256);
