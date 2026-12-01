// Cálculos de plata de los pedidos y del costo de los productos. Son funciones puras
// (no tocan la base) para poder probarlas solas y usarlas igual en todos lados.

export const roundMoney = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Total de un pedido: suma de subtotales menos el descuento del cliente (en %).
export const orderTotal = (items, discountPercent = 0) => {
  const subtotal = items.reduce((acc, it) => acc + Number(it.subtotal), 0);
  const discount = Number(discountPercent) || 0;
  return roundMoney(subtotal - subtotal * (discount / 100));
};

// Línea de pedido con el precio y el costo actuales del producto.
export const pricedLine = (product, quantity) => ({
  unitPrice: product.price,
  subtotal: roundMoney(product.price * quantity),
  unitCost: product.internalPrice ?? null,
});

// Costo promedio ponderado al ingresar mercadería:
//   (stock actual × costo actual + unidades compradas × costo de compra) / stock total
// Si no había stock, o el producto no tenía costo, el costo nuevo es el de la compra.
export const weightedAverageCost = ({ currentStock, currentCost, quantity, unitCost }) => {
  const stock = Math.max(0, Number(currentStock) || 0);
  if (stock === 0 || currentCost === null || currentCost === undefined) {
    return roundMoney(unitCost);
  }
  return roundMoney((stock * currentCost + quantity * unitCost) / (stock + quantity));
};
