import { test } from "node:test";
import assert from "node:assert/strict";
import { roundMoney, orderTotal, pricedLine, weightedAverageCost } from "../../src/utils/pricing.js";

test("roundMoney redondea a centavos sin errores de punto flotante", () => {
  assert.equal(roundMoney(0.1 + 0.2), 0.3);
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(10), 10);
});

test("orderTotal aplica el descuento del cliente sobre la suma de subtotales", () => {
  const items = [{ subtotal: 1000 }, { subtotal: 500 }];
  assert.equal(orderTotal(items, 0), 1500);
  assert.equal(orderTotal(items, 10), 1350);
  assert.equal(orderTotal(items, undefined), 1500);
  assert.equal(orderTotal([], 10), 0);
});

test("pricedLine toma el precio y el costo actuales del producto", () => {
  assert.deepEqual(pricedLine({ price: 250.5, internalPrice: 100 }, 3), {
    unitPrice: 250.5,
    subtotal: 751.5,
    unitCost: 100,
  });
  assert.equal(pricedLine({ price: 10, internalPrice: null }, 1).unitCost, null);
  assert.equal(pricedLine({ price: 10 }, 1).unitCost, null);
});

test("weightedAverageCost promedia lo que había con lo que entra", () => {
  // 10 unidades a $100 + 10 a $200 = 20 a $150
  assert.equal(weightedAverageCost({ currentStock: 10, currentCost: 100, quantity: 10, unitCost: 200 }), 150);
  // 30 a $100 + 10 a $140 = 40 a $110
  assert.equal(weightedAverageCost({ currentStock: 30, currentCost: 100, quantity: 10, unitCost: 140 }), 110);
});

test("weightedAverageCost usa el costo de compra si no había stock o costo", () => {
  assert.equal(weightedAverageCost({ currentStock: 0, currentCost: 100, quantity: 5, unitCost: 300 }), 300);
  assert.equal(weightedAverageCost({ currentStock: 8, currentCost: null, quantity: 5, unitCost: 300 }), 300);
  assert.equal(weightedAverageCost({ currentStock: -2, currentCost: 100, quantity: 5, unitCost: 300 }), 300);
});
