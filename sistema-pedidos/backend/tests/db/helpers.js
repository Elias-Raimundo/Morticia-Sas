// Pruebas contra una base PostgreSQL de verdad, SOLO de pruebas.
//
//   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5434/pedidos_test npm run test:db
//
// Cada prueba vacía la base, así que se niega a correr si el nombre de la base no
// contiene "test" (para que nunca se borre la base real por error).
import "dotenv/config";

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error("Falta TEST_DATABASE_URL. Configurá una base PostgreSQL exclusiva para pruebas.");
  process.exit(1);
}
const dbName = new URL(url).pathname.replace(/^\//, "");
if (!/test/i.test(dbName)) {
  console.error(`La base "${dbName}" no parece de pruebas (su nombre tiene que contener "test"). No se ejecuta nada.`);
  process.exit(1);
}

process.env.DATABASE_URL = url;
process.env.JWT_SECRET ||= "secreto-de-pruebas-123";
// El mailer exige una clave para cargarse. En las pruebas los admins no reciben mails
// (receiveOrderEmails: false), así que nunca se llega a enviar nada.
process.env.RESEND_API_KEY = "re_test_no_se_usa";
process.env.MAIL_DISABLED = "1"; // ningún mail sale desde las pruebas

export const { default: prisma } = await import("../../src/prisma.js");

const TABLES = [
  "Notification", "OrderItem", "Order", "QuoteItem", "Quote", "BalanceMovement",
  "ProviderMovement", "InvoiceInstallment", "InvoiceItem", "Invoice", "Provider",
  "ExpenseInstallment", "Expense", "ExpenseCategory", "AssetPayment", "AssetHistory", "Asset",
  "ProductHistory", "Product", "Category", "Setting", "BillingMonth", "User",
];

export const resetDb = async () => {
  await prisma.$executeRawUnsafe(
    `TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`
  );
};

let seq = 0;
const uniq = () => `${Date.now()}-${++seq}`;

export const createAdmin = (data = {}) =>
  prisma.user.create({
    data: {
      name: "Admin", lastName: "Test", email: `admin-${uniq()}@test.local`, password: "x",
      role: "admin", address: "-", dniCuil: `adm-${uniq()}`, phone: "-",
      receiveOrderEmails: false, // nunca mandar mails desde las pruebas
      ...data,
    },
  });

export const createClient = (data = {}) =>
  prisma.user.create({
    data: {
      name: "Sucursal", lastName: "Test", email: `cli-${uniq()}@test.local`, password: "x",
      role: "client", address: "-", dniCuil: `cli-${uniq()}`, phone: "-",
      ...data,
    },
  });

export const createProduct = (data = {}) =>
  prisma.product.create({
    data: { name: `Producto ${uniq()}`, unit: "unidad", price: 100, stock: 50, ...data },
  });

// Fecha de entrega válida: dentro de 3 días, en el formato que manda el frontend
export const futureDate = (days = 3) => {
  const d = new Date(Date.now() + days * 86400000);
  return `${d.toISOString().slice(0, 10)}T00:00:00`;
};

export const balanceOf = async (userId) => {
  const rows = await prisma.balanceMovement.findMany({ where: { userId } });
  return Math.round(rows.reduce((acc, m) => acc + Number(m.amount), 0) * 100) / 100;
};
