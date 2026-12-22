import assert from "node:assert/strict";
import { test } from "node:test";
import { businessName } from "./businessName.ts";

test("demo businesses and their copies are named plainly, added ones by their owner", () => {
  const shop = { slug: "fintech_checkout", name: "Fintech & E-Commerce Checkout", industry_template: "fintech_checkout", is_yours: false };
  assert.equal(businessName(shop), "Online shop checkout");
  assert.equal(businessName({ ...shop, slug: "fintech_checkout_1a2b3c4d", name: `${shop.name} (your copy)`, is_yours: true }), "Online shop checkout (your copy)");
  assert.equal(businessName({ slug: "my_shop", name: "My shop", industry_template: null, is_yours: true }), "My shop");
});
