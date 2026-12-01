import { test } from "node:test";
import assert from "node:assert/strict";
import { planDelivery, effectiveQuantity } from "../../src/utils/delivery.js";
import { computeMargins } from "../../src/utils/margin.js";

const items = [
  { id: 1, productId: 10, quantity: 10, unitPrice: 100, subtotal: 1000, product: { name: "Cerveza" } },
  { id: 2, productId: 20, quantity: 5, unitPrice: 200, subtotal: 1000, product: { name: "Vino" } },
];

test("sin detalle, se entrega todo y el saldo no cambia", () => {
  const plan = planDelivery(items, 2000, undefined);
  assert.equal(plan.newTotal, 2000);
  assert.equal(plan.adjustment, 0);
  assert.equal(plan.shortages.length, 0);
  assert.deepEqual(plan.lines.map((l) => l.delivered), [10, 5]);
});

test("8 de 10 cajas: baja el total y la deuda por lo que faltó", () => {
  const plan = planDelivery(items, 2000, [{ itemId: 1, deliveredQuantity: 8 }]);
  assert.equal(plan.newTotal, 1800);
  assert.equal(plan.adjustment, -200);
  assert.equal(plan.shortages.length, 1);
  assert.deepEqual(
    { name: plan.shortages[0].name, delivered: plan.shortages[0].delivered, missing: plan.shortages[0].missing },
    { name: "Cerveza", delivered: 8, missing: 2 }
  );
  // la línea no informada se entregó completa
  assert.equal(plan.lines[1].delivered, 5);
});

test("se mantiene el descuento que tuvo el pedido", () => {
  // pedido con 10% de descuento: total 1800 sobre 2000
  const plan = planDelivery(items, 1800, [{ itemId: 2, deliveredQuantity: 0 }]);
  assert.equal(plan.newTotal, 900); // 1000 × 0,9
  assert.equal(plan.adjustment, -900);
});

test("no se puede entregar más de lo pedido, ni negativos, ni fracciones", () => {
  assert.throws(() => planDelivery(items, 2000, [{ itemId: 1, deliveredQuantity: 11 }]), /más de lo pedido/);
  assert.throws(() => planDelivery(items, 2000, [{ itemId: 1, deliveredQuantity: -1 }]), /inválida/);
  assert.throws(() => planDelivery(items, 2000, [{ itemId: 1, deliveredQuantity: 2.5 }]), /inválida/);
});

test("si no sale nada, hay que cancelar el pedido en vez de entregarlo", () => {
  assert.throws(
    () =>
      planDelivery(items, 2000, [
        { itemId: 1, deliveredQuantity: 0 },
        { itemId: 2, deliveredQuantity: 0 },
      ]),
    /cancelalo/
  );
});

test("rechaza líneas de otro pedido o repetidas", () => {
  assert.throws(() => planDelivery(items, 2000, [{ itemId: 99, deliveredQuantity: 1 }]), /no es de este pedido/);
  assert.throws(
    () =>
      planDelivery(items, 2000, [
        { itemId: 1, deliveredQuantity: 1 },
        { itemId: 1, deliveredQuantity: 2 },
      ]),
    /repetida/
  );
});

test("effectiveQuantity usa lo entregado si se registró", () => {
  assert.equal(effectiveQuantity({ quantity: 10, deliveredQuantity: 8 }), 8);
  assert.equal(effectiveQuantity({ quantity: 10, deliveredQuantity: 0 }), 0);
  assert.equal(effectiveQuantity({ quantity: 10, deliveredQuantity: null }), 10);
  assert.equal(effectiveQuantity({ quantity: 10 }), 10);
});

test("la ganancia cuenta el costo de lo entregado, no de lo pedido", () => {
  const { totals, byProduct } = computeMargins([
    {
      userId: 1,
      total: 800,
      createdAt: new Date("2026-12-01T15:00:00Z"),
      items: [{ productId: 10, quantity: 10, deliveredQuantity: 8, subtotal: 800, unitCost: 60 }],
    },
  ]);
  assert.equal(totals.cost, 480);
  assert.equal(totals.profit, 320);
  assert.equal(byProduct[0].units, 8);
});
