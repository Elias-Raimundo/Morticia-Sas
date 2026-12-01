import { test } from "node:test";
import assert from "node:assert/strict";
import { computeMargins } from "../../src/utils/margin.js";

const order = (over) => ({
  userId: 1,
  user: { name: "Bull Centro" },
  confirmedAt: new Date("2026-11-15T15:00:00Z"),
  createdAt: new Date("2026-11-15T15:00:00Z"),
  ...over,
});

test("ganancia = venta neta - costo congelado en cada línea", () => {
  const { totals, byProduct } = computeMargins([
    order({
      total: 1000,
      items: [{ productId: 1, product: { name: "Cerveza" }, quantity: 10, subtotal: 1000, unitCost: 60 }],
    }),
  ]);
  assert.equal(totals.revenue, 1000);
  assert.equal(totals.cost, 600);
  assert.equal(totals.profit, 400);
  assert.equal(totals.marginPercent, 40);
  assert.equal(byProduct[0].units, 10);
});

test("el descuento del pedido se reparte entre sus líneas", () => {
  const { byProduct, totals } = computeMargins([
    order({
      total: 900, // 10% de descuento sobre 1000
      items: [
        { productId: 1, product: { name: "A" }, quantity: 1, subtotal: 600, unitCost: 300 },
        { productId: 2, product: { name: "B" }, quantity: 1, subtotal: 400, unitCost: 200 },
      ],
    }),
  ]);
  const a = byProduct.find((p) => p.productId === 1);
  const b = byProduct.find((p) => p.productId === 2);
  assert.equal(a.revenue, 540);
  assert.equal(b.revenue, 360);
  assert.equal(totals.profit, 400);
});

test("las líneas sin costo se informan aparte y no inflan el margen", () => {
  const { totals } = computeMargins([
    order({
      total: 1500,
      items: [
        { productId: 1, quantity: 1, subtotal: 1000, unitCost: 500 },
        { productId: 2, quantity: 1, subtotal: 500, unitCost: null },
      ],
    }),
  ]);
  assert.equal(totals.revenue, 1500);
  assert.equal(totals.revenueWithoutCost, 500);
  assert.equal(totals.profit, 500);
  assert.equal(totals.marginPercent, 50);
});

test("agrupa por cliente y por mes (mes argentino)", () => {
  const { byClient, byMonth } = computeMargins([
    order({ total: 100, items: [{ productId: 1, quantity: 1, subtotal: 100, unitCost: 50 }] }),
    order({
      userId: 2,
      user: { name: "Casa Vieja" },
      // 30/11 22:00 en Argentina = 1/12 01:00 UTC: cuenta en noviembre
      confirmedAt: new Date("2026-12-01T01:00:00Z"),
      total: 200,
      items: [{ productId: 1, quantity: 2, subtotal: 200, unitCost: 50 }],
    }),
  ]);
  assert.equal(byClient.length, 2);
  assert.equal(byClient[0].name, "Casa Vieja");
  assert.equal(byClient[0].profit, 100);
  assert.deepEqual(byMonth.map((m) => m.month), ["2026-11"]);
  assert.equal(byMonth[0].profit, 150);
});

test("sin ventas no hay margen", () => {
  const { totals, byProduct } = computeMargins([]);
  assert.equal(totals.revenue, 0);
  assert.equal(totals.marginPercent, null);
  assert.equal(byProduct.length, 0);
});
