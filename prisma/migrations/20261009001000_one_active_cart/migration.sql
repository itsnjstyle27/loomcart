-- A customer has at most one ACTIVE cart. Concurrent "create cart" requests (two tabs, a
-- double click during sign-in merge) hit this index instead of producing two carts.
CREATE UNIQUE INDEX "Cart_one_active_per_user" ON "Cart" ("userId") WHERE status = 'ACTIVE' AND "userId" IS NOT NULL;
