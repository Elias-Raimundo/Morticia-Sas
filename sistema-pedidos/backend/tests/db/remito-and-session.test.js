import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { prisma, resetDb, createAdmin, createClient, createProduct, futureDate } from "./helpers.js";

const orders = await import("../../src/services/order.service.js");
const { authMiddleware } = await import("../../src/middleware/auth.middleware.js");

let admin;
beforeEach(async () => {
  await resetDb();
  admin = await createAdmin();
});
after(() => prisma.$disconnect());

const confirmedOrder = async (client, product, qty) => {
  const draft = await orders.getOrCreateMyDraft(client.id);
  await orders.addItemToOrder(draft.id, client.id, product.id, qty);
  await orders.updateDraftOrder(draft.id, client.id, { deliveryDate: futureDate() });
  await orders.sendOrder(draft.id, client.id);
  return prisma.order.findUnique({ where: { id: draft.id }, include: { items: true } });
};

test("remito de un pedido entregado con faltantes: lo baja el admin y la sucursal dueña", async () => {
  const client = await createClient();
  const p = await createProduct({ price: 100, stock: 20 });
  const order = await confirmedOrder(client, p, 10);

  await assert.rejects(orders.getOrderRemitoPdf(order.id), /cuando el pedido se entrega/);

  await orders.deliverOrder(order.id, { items: [{ itemId: order.items[0].id, deliveredQuantity: 8 }] }, admin.id);

  const pdf = await orders.getOrderRemitoPdf(order.id);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  const own = await orders.getOrderRemitoPdf(order.id, { userId: client.id });
  assert.equal(own.subarray(0, 4).toString(), "%PDF");

  const other = await createClient();
  await assert.rejects(orders.getOrderRemitoPdf(order.id, { userId: other.id }), /No es tu orden/);
});

// Llama al middleware como lo haría Express y devuelve qué pasó
const runAuth = (token, url = "/api/orders/my") =>
  new Promise((resolve) => {
    const headers = {};
    const req = { headers: { authorization: `Bearer ${token}` }, originalUrl: url };
    const res = { setHeader: (k, v) => (headers[k] = v) };
    authMiddleware(req, res, (err) => resolve({ err, headers, user: req.user }));
  });

test("la sesión se renueva sola con el uso, pero no con las consultas automáticas", async () => {
  const client = await createClient();
  const secret = process.env.JWT_SECRET;
  const fresh = jwt.sign({ id: client.id, role: "client" }, secret, { expiresIn: "24h" });
  const old = jwt.sign(
    { id: client.id, role: "client", iat: Math.floor(Date.now() / 1000) - 2 * 3600 },
    secret,
    { expiresIn: "24h" }
  );

  const a = await runAuth(fresh);
  assert.equal(a.err, undefined);
  assert.equal(a.headers["X-Refreshed-Token"], undefined);

  const b = await runAuth(old);
  assert.equal(b.err, undefined);
  const renewed = jwt.decode(b.headers["X-Refreshed-Token"]);
  assert.equal(renewed.id, client.id);
  assert.equal(renewed.exp - renewed.iat, 24 * 3600);

  const c = await runAuth(old, "/api/notifications?read=false");
  assert.equal(c.err, undefined);
  assert.equal(c.headers["X-Refreshed-Token"], undefined);
});

test("un token vencido no entra", async () => {
  const client = await createClient();
  const expired = jwt.sign(
    { id: client.id, role: "client", iat: Math.floor(Date.now() / 1000) - 3600, exp: Math.floor(Date.now() / 1000) - 10 },
    process.env.JWT_SECRET
  );
  const r = await runAuth(expired);
  assert.equal(r.err?.statusCode, 401);
});
