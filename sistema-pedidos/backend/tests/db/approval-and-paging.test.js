import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { prisma, resetDb, createAdmin, createClient, createProduct } from "./helpers.js";

const auth = await import("../../src/services/auth.service.js");
const accounts = await import("../../src/services/account.service.js");
const balance = await import("../../src/services/balance.service.js");
const sales = await import("../../src/services/sale.service.js");
const products = await import("../../src/services/product.service.js");
const { authMiddleware, invalidateUserStatus } = await import("../../src/middleware/auth.middleware.js");

let admin;
beforeEach(async () => {
  await resetDb();
  admin = await createAdmin();
});
after(() => prisma.$disconnect());

const newBranch = {
  name: "Bull Palermo",
  lastName: "Encargado",
  email: "Palermo@Bull.com",
  password: "clave-segura-1",
  dniCuil: "30-71234567-8",
  address: "Honduras 5000",
  phone: "11 5555-1234",
};

const runAuth = (token) =>
  new Promise((resolve) => {
    const req = { headers: { authorization: `Bearer ${token}` }, originalUrl: "/api/orders/my" };
    authMiddleware(req, { setHeader() {} }, (err) => resolve(err));
  });

test("una cuenta registrada queda pendiente, no puede entrar y avisa a los admins", async () => {
  const user = await auth.register(newBranch);
  assert.equal(user.pendingApproval, true);
  assert.equal(user.password, undefined);

  await assert.rejects(
    auth.login({ email: "palermo@bull.com", password: "clave-segura-1" }),
    /todavía no fue aprobada/
  );

  // aunque consiguiera un token, no pasa
  const token = jwt.sign({ id: user.id, role: "client" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  invalidateUserStatus(user.id);
  const err = await runAuth(token);
  assert.equal(err?.statusCode, 401);

  const note = await prisma.notification.findFirst({ where: { userId: admin.id } });
  assert.match(note.message, /Cuenta nueva para aprobar: Bull Palermo/);
  assert.equal(note.link, "/dashboard/admin#pendientes");

  // no aparece en las listas de clientes (ventas, administración) hasta aprobarla
  const clients = await balance.getAllClientsBalances();
  assert.equal(clients.some((c) => c.id === user.id), false);
  const pending = await accounts.listPendingAccounts();
  assert.deepEqual(pending.map((p) => p.id), [user.id]);
});

test("al aprobarla puede entrar, aparece en los clientes y recibe el aviso", async () => {
  const user = await auth.register(newBranch);

  await accounts.approveAccount(user.id);

  const login = await auth.login({ email: "palermo@bull.com", password: "clave-segura-1" });
  assert.ok(login.token);
  const token = jwt.sign({ id: user.id, role: "client" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  assert.equal(await runAuth(token), undefined);

  const clients = await balance.getAllClientsBalances();
  assert.equal(clients.some((c) => c.id === user.id), true);
  assert.deepEqual(await accounts.listPendingAccounts(), []);
  const note = await prisma.notification.findFirst({ where: { userId: user.id } });
  assert.match(note.message, /aprobada/);

  // aprobar dos veces no hace nada raro
  await assert.rejects(accounts.approveAccount(user.id), /No hay una cuenta pendiente/);
});

test("rechazarla la borra y se puede volver a registrar", async () => {
  const user = await auth.register(newBranch);
  const r = await accounts.deleteAccount(user.id, admin.id);
  assert.equal(r.result, "deleted");
  const again = await auth.register(newBranch);
  assert.equal(again.pendingApproval, true);
});

test("las cuentas que ya existían siguen entrando como siempre", async () => {
  const client = await createClient();
  assert.equal(client.pendingApproval, false);
  const token = jwt.sign({ id: client.id, role: "client" }, process.env.JWT_SECRET, { expiresIn: "1h" });
  assert.equal(await runAuth(token), undefined);
});

test("últimas ventas al público: de a 7, de la más nueva a la más vieja", async () => {
  const p = await createProduct({ price: 100, stock: 100 });
  for (let i = 0; i < 9; i++) {
    await sales.createSale(
      { customer: { name: `Cliente ${i}` }, items: [{ productId: p.id, quantity: 1 }], paymentMethod: "efectivo" },
      admin.id
    );
  }

  const first = await sales.listSales({ skip: 0, take: 7 });
  const second = await sales.listSales({ skip: 7, take: 7 });

  assert.equal(first.total, 9);
  assert.equal(first.items.length, 7);
  assert.equal(second.items.length, 2);
  assert.equal(first.items[0].customer.name, "Cliente 8");
  assert.equal(second.items[1].customer.name, "Cliente 0");
});

test("la auditoría pagina todo el historial, no solo los últimos cambios", async () => {
  const p = await createProduct({ price: 100 });
  for (let i = 1; i <= 5; i++) {
    await products.updateProduct(p.id, { price: 100 + i }, admin.id);
  }

  const page1 = await products.getAllProductHistory({ skip: 0, take: 2 });
  const page3 = await products.getAllProductHistory({ skip: 4, take: 2 });
  assert.equal(page1.total, 5);
  assert.equal(page1.items.length, 2);
  assert.equal(page3.items.length, 1);
  assert.equal(page1.items[0].newValue, 105);
});
