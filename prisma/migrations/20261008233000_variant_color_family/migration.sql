-- Normalised colour family for faceted filtering and recommendation features.
ALTER TABLE "ProductVariant" ADD COLUMN "colorFamily" VARCHAR(20) NOT NULL;

CREATE INDEX "ProductVariant_colorFamily_idx" ON "ProductVariant"("colorFamily");
CREATE INDEX "ProductVariant_size_idx" ON "ProductVariant"("size");
