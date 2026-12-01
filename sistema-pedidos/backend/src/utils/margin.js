import { roundMoney } from "./pricing.js";
import { effectiveQuantity } from "./delivery.js";

const AR_TZ = "America/Argentina/Buenos_Aires";
const monthKey = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: AR_TZ, year: "numeric", month: "2-digit" }).format(
    new Date(date)
  ); // "2026-12"

const emptyBucket = (extra) => ({
  ...extra,
  revenue: 0, // venta neta (con el descuento aplicado)
  cost: 0, // costo de lo vendido, con el costo congelado en cada línea
  profit: 0, // revenue - cost, solo de las líneas que tienen costo
  revenueWithoutCost: 0, // venta de líneas sin costo registrado (pedidos viejos o productos sin costo)
});

const finish = (b) => {
  const revenueWithCost = b.revenue - b.revenueWithoutCost;
  return {
    ...b,
    revenue: roundMoney(b.revenue),
    cost: roundMoney(b.cost),
    profit: roundMoney(b.profit),
    revenueWithoutCost: roundMoney(b.revenueWithoutCost),
    // margen sobre la venta que sí tiene costo; null si no hay de dónde calcularlo
    marginPercent: revenueWithCost > 0 ? roundMoney((b.profit / revenueWithCost) * 100) : null,
  };
};

// Ganancia bruta de un conjunto de pedidos (confirmados / entregados).
// El descuento del pedido se reparte entre sus líneas en proporción a su subtotal,
// así la venta de cada producto es lo que realmente se cobró.
// orders: [{ userId, user?: { name }, total, confirmedAt?, createdAt, items: [{ productId, product?: { name }, quantity, subtotal, unitCost }] }]
export const computeMargins = (orders) => {
  const totals = emptyBucket({});
  const byProduct = new Map();
  const byClient = new Map();
  const byMonth = new Map();

  for (const order of orders) {
    const gross = order.items.reduce((acc, it) => acc + Number(it.subtotal), 0);
    const factor = gross > 0 ? Number(order.total) / gross : 0;
    const month = monthKey(order.confirmedAt ?? order.createdAt);

    const client =
      byClient.get(order.userId) ??
      emptyBucket({ userId: order.userId, name: order.user?.name ?? `Cliente #${order.userId}` });
    const monthBucket = byMonth.get(month) ?? emptyBucket({ month });

    for (const it of order.items) {
      const revenue = Number(it.subtotal) * factor;
      const hasCost = it.unitCost !== null && it.unitCost !== undefined;
      const qty = effectiveQuantity(it); // lo entregado, no lo pedido
      const cost = hasCost ? Number(it.unitCost) * qty : 0;

      const product =
        byProduct.get(it.productId) ??
        emptyBucket({ productId: it.productId, productName: it.product?.name ?? `#${it.productId}`, units: 0 });
      product.units += qty;

      for (const b of [totals, product, client, monthBucket]) {
        b.revenue += revenue;
        if (hasCost) {
          b.cost += cost;
          b.profit += revenue - cost;
        } else {
          b.revenueWithoutCost += revenue;
        }
      }
      byProduct.set(it.productId, product);
    }

    byClient.set(order.userId, client);
    byMonth.set(month, monthBucket);
  }

  return {
    totals: finish(totals),
    byProduct: [...byProduct.values()].map(finish).sort((a, b) => b.profit - a.profit),
    byClient: [...byClient.values()].map(finish).sort((a, b) => b.profit - a.profit),
    byMonth: [...byMonth.values()].map(finish).sort((a, b) => a.month.localeCompare(b.month)),
  };
};
