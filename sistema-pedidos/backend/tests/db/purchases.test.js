import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prisma, resetDb, createAdmin, createProduct } from "./helpers.js";

const invoices = await import("../../src/services/invoice.service.js");
const expenses = await import("../../src/services/expense.service.js");

let admin;
let provider;
beforeEach(async () => {
  await resetDb();
  admin = await createAdmin();
  provider = await prisma.provider.create({ data: { name: "Distribuidora Test" } });
});
after(() => prisma.$disconnect());

const invoice = (items, extra = {}) =>
  invoices.createInvoice({ providerId: provider.id, paymentType: "fiado", items, userId: admin.id, ...extra });

test("una compra suma stock y el costo pasa a ser el promedio ponderado", async () => {
  const p = await createProduct({ stock: 10, internalPrice: 100 });

  await invoice([{ productId: p.id, quantity: 10, unitCost: 200 }]);

  const after = await prisma.product.findUnique({ where: { id: p.id } });
  assert.equal(after.stock, 20);
  assert.equal(after.internalPrice, 150); // (10×100 + 10×200) / 20
  assert.equal(after.lastCost, 200);
});

test("sin stock previo, el costo es el de la compra", async () => {
  const p = await createProduct({ stock: 0, internalPrice: 100 });
  await invoice([{ productId: p.id, quantity: 5, unitCost: 300 }]);
  assert.equal((await prisma.product.findUnique({ where: { id: p.id } })).internalPrice, 300);
});

test("dos compras simultáneas del mismo producto suman bien el stock", async () => {
  const p = await createProduct({ stock: 0 });
  await Promise.all([
    invoice([{ productId: p.id, quantity: 10, unitCost: 100 }]),
    invoice([{ productId: p.id, quantity: 10, unitCost: 300 }]),
  ]);
  const after = await prisma.product.findUnique({ where: { id: p.id } });
  assert.equal(after.stock, 20);
  assert.equal(after.internalPrice, 200);
});

test("doble clic al pagar una cuota de proveedor: se registra un solo pago", async () => {
  const p = await createProduct();
  const inv = await invoice([{ productId: p.id, quantity: 2, unitCost: 500 }], {
    paymentType: "cuotas",
    installments: [
      { amount: 500, dueDate: "2027-01-10" },
      { amount: 500, dueDate: "2027-02-10" },
    ],
  });
  const [first] = inv.installments.sort((a, b) => a.number - b.number);

  const results = await Promise.allSettled([
    invoices.payInstallment(first.id, { method: "transferencia" }),
    invoices.payInstallment(first.id, { method: "transferencia" }),
  ]);

  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const payments = await prisma.providerMovement.findMany({ where: { invoiceId: inv.id, type: "payment" } });
  assert.equal(payments.length, 1);
  await assert.rejects(invoices.payInstallment(first.id, {}), /ya está paga/);
});

test("doble clic al pagar una cuota de gasto: queda paga una vez y cierra el gasto al final", async () => {
  const expense = await prisma.expense.create({
    data: {
      description: "Préstamo",
      category: "General",
      amount: 200,
      isInstallment: true,
      installments: {
        create: [
          { number: 1, amount: 100, dueDate: new Date("2027-01-10T12:00:00Z") },
          { number: 2, amount: 100, dueDate: new Date("2027-02-10T12:00:00Z") },
        ],
      },
    },
    include: { installments: { orderBy: { number: "asc" } } },
  });
  const [c1, c2] = expense.installments;

  const results = await Promise.allSettled([expenses.payInstallment(c1.id), expenses.payInstallment(c1.id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await prisma.expense.findUnique({ where: { id: expense.id } })).paid, false);

  await expenses.payInstallment(c2.id);
  assert.equal((await prisma.expense.findUnique({ where: { id: expense.id } })).paid, true);
});
