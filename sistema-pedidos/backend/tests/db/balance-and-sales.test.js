import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, resetDb, createAdmin, createClient, createProduct, balanceOf } from "./helpers.js";

const balance = await import("../../src/services/balance.service.js");
const sales = await import("../../src/services/sale.service.js");
const orders = await import("../../src/services/order.service.js");
const stats = await import("../../src/services/stats.service.js");

let admin;
beforeEach(async () => {
  await resetDb();
  admin = await createAdmin();
});
after(() => prisma.$disconnect());

test("un pago baja la deuda de la sucursal", async () => {
  const client = await createClient();
  await prisma.balanceMovement.create({
    data: { userId: client.id, type: "order", description: "Pedido", amount: 1000 },
  });

  await balance.registerPayment(client.id, 400, "Transferencia");

  assert.equal(await balanceOf(client.id), 600);
  const { balance: shown } = await balance.getUserBalanceAdmin(client.id);
  assert.equal(shown, 600);
});

test("no se aceptan pagos en cero o negativos", async () => {
  const client = await createClient();
  await assert.rejects(balance.registerPayment(client.id, 0), /Monto inválido/);
  await assert.rejects(balance.registerPayment(client.id, -10), /Monto inválido/);
});

test("venta de mostrador cobrada en el momento: baja stock, guarda costo y el saldo queda en cero", async () => {
  const p = await createProduct({ price: 200, internalPrice: 120, stock: 10 });

  const { order } = await sales.createSale(
    { customer: { name: "Local de paso" }, items: [{ productId: p.id, quantity: 3 }], paymentMethod: "efectivo" },
    admin.id
  );

  assert.equal(order.total, 600);
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).stock, 7);
  const [item] = await prisma.orderItem.findMany({ where: { orderId: order.id } });
  assert.equal(item.unitCost, 120);
  assert.equal(await balanceOf(order.customer.id), 0);
});

test("venta de mostrador a cuenta: queda la deuda; anularla devuelve stock y deuda", async () => {
  const client = await createClient({ discount: 10 });
  const p = await createProduct({ price: 100, stock: 10 });

  const { order } = await sales.createSale(
    { customer: { id: client.id }, items: [{ productId: p.id, quantity: 5 }] },
    admin.id
  );
  assert.equal(order.total, 450);
  assert.equal(await balanceOf(client.id), 450);

  await orders.cancelOrder(order.id, admin.id);
  assert.equal(await balanceOf(client.id), 0);
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).stock, 10);
});

test("el resumen de ventas informa la ganancia con el costo de cada venta", async () => {
  const p = await createProduct({ price: 100, internalPrice: 70, stock: 100 });
  await sales.createSale(
    { customer: { name: "A" }, items: [{ productId: p.id, quantity: 10 }], paymentMethod: "efectivo" },
    admin.id
  );
  // sube el costo después de la venta: la ganancia de esa venta no cambia
  await prisma.product.update({ where: { id: p.id }, data: { internalPrice: 90 } });

  const { margins } = await stats.getProductsStatsService({});

  assert.equal(margins.totals.revenue, 1000);
  assert.equal(margins.totals.cost, 700);
  assert.equal(margins.totals.profit, 300);
  assert.equal(margins.totals.marginPercent, 30);
});
