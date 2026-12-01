import { roundMoney } from "./pricing.js";

// Cantidad que efectivamente salió de una línea: lo entregado si ya se registró,
// si no lo pedido (pedidos sin entregar todavía, o entregados antes de que existieran
// las entregas parciales, que siempre se entregaban completos).
export const effectiveQuantity = (item) => item.deliveredQuantity ?? item.quantity;

// Arma la entrega de un pedido.
//   items: líneas del pedido [{ id, productId, quantity, unitPrice, subtotal, product?: { name } }]
//   orderTotal: total actual del pedido (ya con el descuento que tuvo al confirmarse)
//   delivered: [{ itemId, deliveredQuantity }] o null/undefined = se entregó todo
//
// El descuento del pedido se mantiene igual: se toma la proporción entre el total y la
// suma de subtotales (así funciona aunque el descuento del cliente haya cambiado después,
// o una venta haya tenido un descuento puntual).
export const planDelivery = (items, orderTotal, delivered) => {
  const byItem = new Map();
  for (const d of delivered ?? []) {
    if (byItem.has(d.itemId)) throw new Error(`La línea ${d.itemId} viene repetida`);
    byItem.set(d.itemId, d.deliveredQuantity);
  }
  for (const id of byItem.keys()) {
    if (!items.some((it) => it.id === id)) throw new Error(`La línea ${id} no es de este pedido`);
  }

  const gross = items.reduce((acc, it) => acc + Number(it.subtotal), 0);
  const factor = gross > 0 ? Number(orderTotal) / gross : 1;

  const lines = items.map((it) => {
    const qty = byItem.has(it.id) ? byItem.get(it.id) : it.quantity; // lo no informado se entregó completo
    if (!Number.isInteger(qty) || qty < 0) {
      throw new Error(`Cantidad entregada inválida para ${it.product?.name ?? `la línea ${it.id}`}`);
    }
    if (qty > it.quantity) {
      throw new Error(
        `No se puede entregar más de lo pedido de ${it.product?.name ?? `la línea ${it.id}`} (pedido: ${it.quantity})`
      );
    }
    return {
      itemId: it.id,
      productId: it.productId,
      name: it.product?.name ?? `Producto #${it.productId}`,
      ordered: it.quantity,
      delivered: qty,
      missing: it.quantity - qty,
      subtotal: roundMoney(qty * it.unitPrice),
    };
  });

  if (lines.every((l) => l.delivered === 0)) {
    throw new Error("No se entregó ningún producto: si el pedido no sale, cancelalo.");
  }

  const newGross = lines.reduce((acc, l) => acc + l.subtotal, 0);
  const newTotal = roundMoney(newGross * factor);
  const shortages = lines.filter((l) => l.missing > 0);

  return {
    lines,
    shortages,
    newTotal,
    adjustment: roundMoney(newTotal - Number(orderTotal)), // negativo = baja la deuda
  };
};
