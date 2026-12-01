import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, resetDb, createAdmin, createClient, createProduct, futureDate, balanceOf } from "./helpers.js";

const orders = await import("../../src/services/order.service.js");
const stats = await import("../../src/services/stats.service.js");

let admin;
beforeEach(async () => {
  await resetDb();
  admin = await createAdmin();
});
after(() => prisma.$disconnect());

// Pedido confirmado de una sucursal
const confirmedOrder = async (client, lines) => {
  const draft = await orders.getOrCreateMyDraft(client.id);
  for (const [product, qty] of lines) {
    await orders.addItemToOrder(draft.id, client.id, product.id, qty);
  }
  await orders.updateDraftOrder(draft.id, client.id, { deliveryDate: futureDate() });
  await orders.sendOrder(draft.id, client.id);
  return prisma.order.findUnique({ where: { id: draft.id }, include: { items: true } });
};

const stockOf = async (p) => (await prisma.product.findUnique({ where: { id: p.id } })).stock;

test("entrega completa: el saldo y el stock no cambian", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, stock: 20 });
  const order = await confirmedOrder(client, [[p, 10]]);

  const result = await orders.deliverOrder(order.id, {}, admin.id);

  assert.equal(result.adjustment, 0);
  assert.equal(await balanceOf(client.id), 1000);
  assert.equal(await stockOf(p), 10);
  const saved = await prisma.order.findUnique({ where: { id: order.id }, include: { items: true } });
  assert.equal(saved.status, "delivered");
  assert.equal(saved.hasShortage, false);
  assert.ok(saved.deliveredAt);
  assert.equal(saved.items[0].deliveredQuantity, 10);
});

test("8 de 10 cajas: baja la deuda, lo que faltó vuelve al stock y queda registrado", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, internalPrice: 60, stock: 20 });
  const order = await confirmedOrder(client, [[p, 10]]);

  const result = await orders.deliverOrder(
    order.id,
    { items: [{ itemId: order.items[0].id, deliveredQuantity: 8 }] },
    admin.id
  );

  assert.equal(result.adjustment, -200);
  assert.equal(await balanceOf(client.id), 800);
  assert.equal(await stockOf(p), 12); // 20 - 10 al confirmar + 2 que no salieron
  const saved = await prisma.order.findUnique({ where: { id: order.id }, include: { items: true } });
  assert.equal(Number(saved.total), 800);
  assert.equal(saved.hasShortage, true);
  assert.equal(saved.items[0].deliveredQuantity, 8);
  assert.equal(saved.items[0].subtotal, 800);

  const adj = await prisma.balanceMovement.findFirst({ where: { userId: client.id, type: "delivery_adjustment" } });
  assert.match(adj.description, /8 de 10/);
  const note = await prisma.notification.findFirst({ where: { userId: client.id, orderId: order.id }, orderBy: { id: "desc" } });
  assert.match(note.message, /faltantes/);
  const hist = await prisma.productHistory.findFirst({ where: { productId: p.id, source: "faltante" } });
  assert.equal(hist.newValue - hist.oldValue, 2);

  // la ganancia cuenta 8 unidades, no 10
  const { margins } = await stats.getProductsStatsService({});
  assert.equal(margins.totals.revenue, 800);
  assert.equal(margins.totals.cost, 480);
});

test("faltante dado por perdido: no vuelve al stock pero igual baja la deuda", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, stock: 20 });
  const order = await confirmedOrder(client, [[p, 10]]);

  await orders.deliverOrder(
    order.id,
    { items: [{ itemId: order.items[0].id, deliveredQuantity: 7 }], restock: false },
    admin.id
  );

  assert.equal(await stockOf(p), 10);
  assert.equal(await balanceOf(client.id), 700);
});

test("con descuento del cliente, el ajuste respeta el descuento del pedido", async () => {
  const client = await createClient({ discount: 10 });
  const p = await createProduct({ price: 100, stock: 20 });
  const order = await confirmedOrder(client, [[p, 10]]); // 900
  // el descuento cambia después: no afecta a este pedido
  await prisma.user.update({ where: { id: client.id }, data: { discount: 30 } });

  await orders.deliverOrder(order.id, { items: [{ itemId: order.items[0].id, deliveredQuantity: 5 }] }, admin.id);

  assert.equal(await balanceOf(client.id), 450);
});

test("apretar Entregar dos veces no ajusta el saldo dos veces", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, stock: 20 });
  const order = await confirmedOrder(client, [[p, 10]]);
  const body = { items: [{ itemId: order.items[0].id, deliveredQuantity: 8 }] };

  const results = await Promise.allSettled([
    orders.deliverOrder(order.id, body, admin.id),
    orders.deliverOrder(order.id, body, admin.id),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await balanceOf(client.id), 800);
  assert.equal(await stockOf(p), 12);
});

test("no deja entregar más de lo pedido ni un pedido vacío, y no cambia nada", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, stock: 20 });
  const order = await confirmedOrder(client, [[p, 10]]);
  const itemId = order.items[0].id;

  await assert.rejects(orders.deliverOrder(order.id, { items: [{ itemId, deliveredQuantity: 11 }] }, admin.id), /más de lo pedido/);
  await assert.rejects(orders.deliverOrder(order.id, { items: [{ itemId, deliveredQuantity: 0 }] }, admin.id), /cancelalo/);

  assert.equal((await prisma.order.findUnique({ where: { id: order.id } })).status, "confirmed");
  assert.equal(await balanceOf(client.id), 1000);
});
