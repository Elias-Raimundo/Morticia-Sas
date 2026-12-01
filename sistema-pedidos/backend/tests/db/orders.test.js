import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, resetDb, createAdmin, createClient, createProduct, futureDate, balanceOf } from "./helpers.js";

const orders = await import("../../src/services/order.service.js");

beforeEach(async () => {
  await resetDb();
  await createAdmin();
});
after(() => prisma.$disconnect());

// Arma un carrito con productos y fecha de entrega, como lo hace la sucursal
const draftWith = async (client, lines) => {
  const draft = await orders.getOrCreateMyDraft(client.id);
  for (const [product, qty] of lines) {
    await orders.addItemToOrder(draft.id, client.id, product.id, qty);
  }
  await orders.updateDraftOrder(draft.id, client.id, { deliveryDate: futureDate() });
  return draft;
};

test("confirmar descuenta stock, congela costo y suma la deuda de la sucursal", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, internalPrice: 60, stock: 20 });
  const draft = await draftWith(client, [[p, 5]]);

  const sent = await orders.sendOrder(draft.id, client.id);

  assert.equal(sent.status, "confirmed");
  assert.equal(Number(sent.total), 500);
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).stock, 15);
  const [item] = await prisma.orderItem.findMany({ where: { orderId: draft.id } });
  assert.equal(item.unitCost, 60);
  assert.equal(await balanceOf(client.id), 500);
  assert.deepEqual(sent.priceChanges, []);
});

test("si el precio cambió desde que se cargó el carrito, se confirma con el precio nuevo", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, stock: 20 });
  const draft = await draftWith(client, [[p, 2]]);

  await prisma.product.update({ where: { id: p.id }, data: { price: 130 } });
  const sent = await orders.sendOrder(draft.id, client.id);

  assert.equal(Number(sent.total), 260);
  const [item] = await prisma.orderItem.findMany({ where: { orderId: draft.id } });
  assert.equal(item.unitPrice, 130);
  assert.equal(item.subtotal, 260);
  assert.equal(await balanceOf(client.id), 260);
  assert.equal(sent.priceChanges.length, 1);
  assert.equal(sent.priceChanges[0].oldPrice, 100);
  assert.equal(sent.priceChanges[0].newPrice, 130);
});

test("si el descuento de la sucursal cambió, se confirma con el descuento nuevo", async () => {
  const client = await createClient({ discount: 0 });
  const p = await createProduct({ price: 100, stock: 20 });
  const draft = await draftWith(client, [[p, 10]]);

  await prisma.user.update({ where: { id: client.id }, data: { discount: 10 } });
  const sent = await orders.sendOrder(draft.id, client.id);

  assert.equal(Number(sent.total), 900);
  assert.equal(await balanceOf(client.id), 900);
});

test("al abrir el carrito se ven los precios actuales", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, stock: 20 });
  const draft = await draftWith(client, [[p, 1]]);

  await prisma.product.update({ where: { id: p.id }, data: { price: 120 } });
  const reopened = await orders.getOrCreateMyDraft(client.id);

  assert.equal(reopened.id, draft.id);
  assert.equal(reopened.items[0].unitPrice, 120);
  assert.equal(Number(reopened.total), 120);
  assert.equal(reopened.priceChanges.length, 1);
});

test("no se confirma con fecha de hoy ni sin stock suficiente", async () => {
  const client = await createClient();
  const p = await createProduct({ stock: 3 });
  const draft = await draftWith(client, [[p, 3]]);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  await orders.updateDraftOrder(draft.id, client.id, { deliveryDate: `${today}T00:00:00` });
  await assert.rejects(orders.sendOrder(draft.id, client.id), /posterior a hoy/);

  await orders.updateDraftOrder(draft.id, client.id, { deliveryDate: futureDate() });
  await prisma.product.update({ where: { id: p.id }, data: { stock: 2 } }); // otro se llevó una
  await assert.rejects(orders.sendOrder(draft.id, client.id), /Stock insuficiente/);

  // nada cambió: ni stock, ni estado, ni deuda
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).stock, 2);
  assert.equal((await prisma.order.findUnique({ where: { id: draft.id } })).status, "draft");
  assert.equal(await balanceOf(client.id), 0);
});

test("dos sucursales confirmando a la vez el último stock: solo una lo consigue", async () => {
  const p = await createProduct({ stock: 5 });
  const a = await createClient();
  const b = await createClient();
  const da = await draftWith(a, [[p, 5]]);
  const db = await draftWith(b, [[p, 5]]);

  const results = await Promise.allSettled([orders.sendOrder(da.id, a.id), orders.sendOrder(db.id, b.id)]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).stock, 0);
});

test("cancelar devuelve el stock y deja el saldo en cero", async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin" } });
  const client = await createClient();
  const p = await createProduct({ stock: 10 });
  const draft = await draftWith(client, [[p, 4]]);
  await orders.sendOrder(draft.id, client.id);

  await orders.cancelOrder(draft.id, admin.id);

  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).stock, 10);
  assert.equal(await balanceOf(client.id), 0);
  assert.equal((await prisma.order.findUnique({ where: { id: draft.id } })).status, "cancelled");
});

test("editar un pedido confirmado ajusta stock y saldo por la diferencia", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, internalPrice: 40, stock: 10 });
  const q = await createProduct({ price: 50, internalPrice: 20, stock: 10 });
  const draft = await draftWith(client, [[p, 2]]);
  await orders.sendOrder(draft.id, client.id);

  await orders.editConfirmedOrder(draft.id, client.id, {
    items: [
      { productId: p.id, quantity: 1 },
      { productId: q.id, quantity: 4 },
    ],
  });

  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).stock, 9);
  assert.equal((await prisma.product.findUnique({ where: { id: q.id } })).stock, 6);
  assert.equal(await balanceOf(client.id), 300); // 1×100 + 4×50
  const added = await prisma.orderItem.findFirst({ where: { orderId: draft.id, productId: q.id } });
  assert.equal(added.unitCost, 20);
});
