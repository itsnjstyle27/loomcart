-- Invariants and search infrastructure that the Prisma schema language cannot express.
-- CHECK constraints and partial indexes are invisible to Prisma's diff, so they survive future
-- `prisma migrate dev` runs. The generated column and its GIN index are mirrored in
-- schema.prisma (dbgenerated default + @@index) for the same reason.

-- Replace the placeholder column with a generated, weighted full-text document:
-- name (A) outranks brand / category path / colours / tags (B).
ALTER TABLE "Product" DROP COLUMN "searchVector";
ALTER TABLE "Product" ADD COLUMN "searchVector" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english'::regconfig, coalesce("name", '')), 'A') ||
    setweight(to_tsvector('english'::regconfig, coalesce("searchDocument", '')), 'B')
) STORED;

-- Full-text search over the generated document.
CREATE INDEX "Product_searchVector_idx" ON "Product" USING GIN ("searchVector");

-- Catalog pricing.
ALTER TABLE "Product" ADD CONSTRAINT "Product_price_nonnegative" CHECK ("priceMinor" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "Product_compare_at_above_price"
    CHECK ("compareAtPriceMinor" IS NULL OR "compareAtPriceMinor" > "priceMinor");
ALTER TABLE "Product" ADD CONSTRAINT "Product_rating_nonnegative" CHECK ("ratingSum" >= 0 AND "ratingCount" >= 0);

-- Inventory can never go negative and reservations can never exceed physical stock.
-- Concurrent checkouts that would oversell fail here even if application checks regress.
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_stock_nonnegative" CHECK ("stockQuantity" >= 0);
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_reserved_within_stock"
    CHECK ("reservedQuantity" >= 0 AND "reservedQuantity" <= "stockQuantity");
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_price_override_nonnegative"
    CHECK ("priceOverrideMinor" IS NULL OR "priceOverrideMinor" >= 0);

ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_quantity_range" CHECK ("quantity" BETWEEN 1 AND 10);
ALTER TABLE "Review" ADD CONSTRAINT "Review_rating_range" CHECK ("rating" BETWEEN 1 AND 5);

-- Orders: totals are internally consistent (prices are GST-inclusive, so tax is not added).
ALTER TABLE "Order" ADD CONSTRAINT "Order_amounts_nonnegative"
    CHECK ("subtotalMinor" >= 0 AND "discountMinor" >= 0 AND "shippingMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" >= 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_total_consistent"
    CHECK ("totalMinor" = "subtotalMinor" - "discountMinor" + "shippingMinor");
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_quantity_positive" CHECK ("quantity" > 0 AND "unitPriceMinor" >= 0);

-- Payments and refunds.
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_refund_within_amount"
    CHECK ("refundedMinor" >= 0 AND "refundedMinor" <= "amountMinor");
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_amount_positive" CHECK ("amountMinor" > 0);

-- Coupons: the global usage cap holds under concurrent redemption.
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_value_nonnegative" CHECK ("value" >= 0 AND "minSubtotalMinor" >= 0);
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_usage_within_limit"
    CHECK ("redemptionCount" >= 0 AND ("usageLimit" IS NULL OR "redemptionCount" <= "usageLimit"));

-- At most one default address per customer.
CREATE UNIQUE INDEX "Address_one_default_per_user" ON "Address" ("userId") WHERE "isDefault";
