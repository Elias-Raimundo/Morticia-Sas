import prisma from "../prisma.js";
import { AppError } from "../utils/AppError.js";
import { buildOrderPdf } from "../utils/orderPdf.js";
import { buildRemitoPdf } from "../utils/remitoPdf.js";
import { sendOrderEmail } from "../utils/mailer.js";
import { escapeHtml, oneLine } from "../utils/html.js";
import { isPlaceholderEmail, customerTaxId } from "../utils/customer.js";
import { logStockMovement } from "../utils/history.js";
import { PAYMENT_METHOD_IDS, getEditWindowMinutes, getEditableUntil, formatWindow } from "../utils/payment.js";
import { isDeliveryAfterToday, parseDeliveryDate } from "../utils/dates.js";
import { roundMoney, orderTotal, pricedLine } from "../utils/pricing.js";
import { planDelivery } from "../utils/delivery.js";

// Pone al día las líneas de un pedido en borrador con el precio actual de cada producto
// y recalcula el total con el descuento actual del cliente. Devuelve qué precios cambiaron
// (para avisarle al cliente) y el total nuevo. Opcionalmente congela también el costo
// (al confirmar el pedido), para poder calcular la ganancia real después.
const refreshDraftPricing = async (tx, orderId, userId, { withCost = false } = {}) => {
  const items = await tx.orderItem.findMany({
    where: { orderId },
    include: { product: true },
  });
  const user = await tx.user.findUnique({ where: { id: userId }, select: { discount: true } });

  const priceChanges = [];
  const finalItems = [];
  for (const item of items) {
    const line = pricedLine(item.product, item.quantity);
    const data = {};
    if (line.unitPrice !== item.unitPrice || line.subtotal !== item.subtotal) {
      data.unitPrice = line.unitPrice;
      data.subtotal = line.subtotal;
      if (line.unitPrice !== item.unitPrice) {
        priceChanges.push({
          productId: item.productId,
          name: item.product.name,
          oldPrice: item.unitPrice,
          newPrice: line.unitPrice,
        });
      }
    }
    if (withCost) data.unitCost = line.unitCost;
    if (Object.keys(data).length > 0) {
      await tx.orderItem.update({ where: { id: item.id }, data });
    }
    finalItems.push({ ...item, ...data });
  }

  const total = orderTotal(finalItems, user?.discount);
  await tx.order.update({ where: { id: orderId }, data: { total } });
  return { total, priceChanges };
};

// Los clientes de venta al público tienen email y CUIT de relleno: no se exponen.
const maskCustomer = (user) =>
  user && {
    ...user,
    email: isPlaceholderEmail(user.email) ? null : user.email,
    ...("dniCuil" in user ? { dniCuil: customerTaxId(user.dniCuil) } : {}),
  };

export const createDraftOrder = async (userId) => {
  return await prisma.order.create({
    data: {
      userId,
      status: "draft",
    },
  });
};


export const getMyOrders = async (userId) => {
  const orders = await prisma.order.findMany({
    where: { 
      userId,
      status: { not: "draft" },   
    },
    include: {
      items: {
        include: {
          product: {
            select: {
              id:true,
              name:true,
            },
          },
        },
      },
    },
    orderBy: {
      createdAt: "desc"
    },
  });

  return orders.map((o) => ({ ...o, editableUntil: getEditableUntil(o) }));
};

export const updateDraftOrder = async (orderId, userId, body) => {
  const id = Number(orderId);
  if (Number.isNaN(id)) throw new AppError("ID inválido", 400);


  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id } });
    if (!order) throw new AppError("Orden no encontrada", 404);
    if (order.userId !== userId) throw new AppError("No es tu orden", 403);
    if (order.status !== "draft") throw new AppError("Solo se puede modificar orden draft", 400);

    const data = {};

    if ("comments" in body) data.comments = String(body.comments ?? "");
    if ("deliveryDate" in body) {
      if (!body.deliveryDate){
        data.deliveryDate = null;
      }else{
        const d = parseDeliveryDate(body.deliveryDate);
        if (!d) throw new AppError("Fecha de entrega inválida", 400);
        data.deliveryDate = d;
      }
    }


    if ("clientPaymentMethod" in body) {
      const m = body.clientPaymentMethod;
      if (m === null || m === "") {
        data.clientPaymentMethod = null;
      } else if (PAYMENT_METHOD_IDS.includes(m)) {
        data.clientPaymentMethod = m;
      } else {
        throw new AppError("Forma de pago inválida", 400);
      }
    }

    const updated = await tx.order.update({
      where: { id},
      data,
      include: { items: { include: { product: true } } },
    });

    return updated;
  });
};


export const addItemToOrder = async (orderId, userId, productId, quantity) => {
  const qty = Number(quantity);
  if (!qty || qty <= 0) throw new AppError("Cantidad inválida", 400);

  return await prisma.$transaction(async (tx) => {

    const order = await tx.order.findUnique({
      where: { id: Number(orderId) },
    });

    if (!order) throw new AppError("Orden no encontrada", 404);
    if (order.userId !== userId) throw new AppError("No es tu orden", 403);
    if (order.status !== "draft") throw new AppError("La orden no está en draft", 400);

    const product = await tx.product.findUnique({
      where: { id: productId },
    });

    if (!product || !product.active)
        throw new AppError("Producto no disponible", 400);

    const existingItem = await tx.orderItem.findFirst({
      where: {
        orderId: Number(orderId),
        productId,
      },
    });

    const requestedQuantity = existingItem ? existingItem.quantity + qty : qty;

    // 🔑 Chequeo atómico de stock
    const stockCheck = await tx.product.findUnique({
      where: { id: productId, stock: { gte: requestedQuantity } },
    });

    if (!stockCheck) {
      throw new AppError(`Stock insuficiente. Disponible: ${product.stock}`, 400);
    }

    const { unitPrice, subtotal } = pricedLine(product, requestedQuantity);
    if (existingItem) {
      await tx.orderItem.update({
        where: { id: existingItem.id },
        data: { quantity: requestedQuantity, unitPrice, subtotal },
      });
    } else {
      await tx.orderItem.create({
        data: { orderId: Number(orderId), productId, quantity: qty, unitPrice, subtotal },
      });
    }

    // total con los precios y el descuento actuales
    await refreshDraftPricing(tx, Number(orderId), userId);
  });
};

export const getAllOrders = async (status) => {
  const whereClause = {
    status: {
      not: "draft",
    },
  };

  if (status) {
    whereClause.status = status;
  }

  const orders = await prisma.order.findMany({
    where: whereClause,
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      items: {
        include: {
          product: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });

  return orders.map((o) => ({ ...o, user: maskCustomer(o.user) }));
};

export const getOrCreateMyDraft = async (userId) => {
  return await prisma.$transaction(async (tx) => {

    // 1️⃣ Buscar draft existente
    let draft = await tx.order.findFirst({
      where: {
        userId,
        status: "draft",
      },
      include: {
        items: {
          include: {
            product: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    // 2️⃣ Si existe y tiene productos, se ponen al día precios y descuento, así el
    // carrito siempre muestra lo que el cliente va a pagar
    if (draft && draft.items.length > 0) {
      const { priceChanges } = await refreshDraftPricing(tx, draft.id, userId);
      draft = await tx.order.findUnique({
        where: { id: draft.id },
        include: { items: { include: { product: true } } },
      });
      draft.priceChanges = priceChanges;
    }

    // 3️⃣ Si no existe, crear uno
    if (!draft) {
      draft = await tx.order.create({
        data: {
          userId,
          status: "draft",
        },
        include: {
          items: {
            include: {
              product: true,
            },
          },
        },
      });
    }

    return draft;
  });
};

export const sendOrder = async (orderId, userId) => {
  // 1) Transacción: cambiar estado + notificaciones
  const result = await prisma.$transaction(async (tx) => {
    const id = Number(orderId);
    if (Number.isNaN(id)) throw new AppError("ID inválido", 400);

    const order = await tx.order.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, name: true, email: true } },
        items: { include: { product: true } },
      },
    });

    if (!order) throw new AppError("Orden no encontrada", 404);
    if (order.userId !== userId) throw new AppError("No es tu orden", 403);
    if (order.status !== "draft") throw new AppError("La orden no está en draft", 400);
    if (!order.items || order.items.length === 0) throw new AppError("La orden esta vacia", 400);
    if (!order.deliveryDate) throw new AppError("La orden debe tener fecha de entrega", 400);

    // se compara con el día de hoy en Argentina, no con el del servidor (UTC)
    if (!isDeliveryAfterToday(order.deliveryDate)) {
      throw new AppError("La fecha de entrega debe ser posterior a hoy", 400);
    }

    for (const item of order.items) {
      if (!item.product || !item.product.active) {
        throw new AppError(`El producto ${item.productId} no está disponible`, 400);
      }
      if (item.quantity > item.product.stock) {
        throw new AppError(`Stock insuficiente para ${item.product.name}. Disponible: ${item.product.stock}`, 400);
      }
    }
    
    for (const item of order.items) {
      const stockUpdate = await tx.product.updateMany({
        where: { id: item.productId, stock: { gte: item.quantity } }, // 🔑 condición atómica
        data: { stock: { decrement: item.quantity } },
      });

      if (stockUpdate.count === 0) {
        throw new AppError(`Stock insuficiente para ${item.product.name}`, 400);
      }

      await logStockMovement(tx, {
        productId: item.productId,
        delta: -item.quantity,
        reason: `Pedido #${id}`,
        userId,
      });
    }

    // Precios, descuento y total se recalculan al confirmar (el carrito pudo quedar
    // armado días antes, con precios viejos), y se congela el costo de cada producto.
    const { total: confirmedTotal, priceChanges } = await refreshDraftPricing(tx, id, order.userId, {
      withCost: true,
    });

    // ✅ Guardamos updated con include (así el PDF tiene todo bien)
    const updated = await tx.order.update({
      where: { id },
      data: { status: "confirmed",
              confirmedAt: new Date(),
      },
      include: {
        user: { select: { id: true, name: true, email: true , phone: true, dniCuil: true, address: true} },
        items: { include: { product: true } },
      },
    });

     

    const admins = await tx.user.findMany({
      where: { role: "admin", active: true },
      select: { id: true, email: true, name: true, receiveOrderEmails: true },
    });

    for (const admin of admins) {
      await tx.notification.create({
        data: {
          userId: admin.id,
          message: `Nueva orden enviada #${updated.id}`,
          orderId: updated.id,
        },
      });
    }

    await tx.balanceMovement.create({
      data: {
        userId: order.userId,
        type:"order",
        description: `Pedido #${order.id} confirmado`,
        amount: confirmedTotal,
      },
    });

    return { order: updated, admins, priceChanges };
  }, { timeout: 15000 });

  const orderToEmail = result.order;
  const adminsToEmail = result.admins;

  // 2) PDF + Email (afuera de la TX)
  void(async () => {
    try {
      const pdfBuffer = await buildOrderPdf(orderToEmail);

      // las notificaciones (campanita) le llegan a todos los admins; el mail con el
      // PDF solo a los que no lo desactivaron
      const adminEmails = adminsToEmail
        .filter((a) => a.receiveOrderEmails)
        .map((a) => a.email)
        .filter(Boolean);

      if (adminEmails.length > 0) {
        await sendOrderEmail({
          to: adminEmails.join(","),
          subject: `📦 Pedido #${orderToEmail.id} - ${oneLine(orderToEmail.user?.name ?? "Cliente")}`,
          html: `
            <div style="font-family: Arial, sans-serif;">
            <h2>Nuevo pedido recibido</h2>
            <p><b>Pedido:</b> #${orderToEmail.id}</p>
            <p><b>Cliente:</b> ${escapeHtml(orderToEmail.user?.name ?? "-")}</p>
            <p><b>Email:</b> ${escapeHtml(orderToEmail.user?.email ?? "-")}</p>
            <p>Adjunto va el PDF con el detalle del pedido.</p>
          </div>
        `,
        replyTo: orderToEmail.user?.email,
        pdfBuffer,
        filename: `pedido-${orderToEmail.id}.pdf`,
      });
    }
  } catch (e) {
    // producción: NO rompas el flujo si falla el mail, solo logueá
    
    // (sin volcar el pedido ni los admins al log: tienen datos personales)
    console.error(`No se pudo enviar el email/PDF del pedido #${orderToEmail?.id}:`, e?.message ?? e);
  }
})();
  return { ...result.order, priceChanges: result.priceChanges };
}



export const cancelOrder = async (orderId, userId) => {
  return await prisma.$transaction(async (tx) => {
    const id = Number(orderId);
    const order = await tx.order.findUnique({
      where: { id },
      include:{
        items:{
          include:{
            product: true
          },
        },
        user: { select: { hasAccess: true } },
      },
    });

    if (!order) throw new AppError("Orden no encontrada", 404);

    // Un pedido común se cancela mientras está confirmado. Una venta al público ya nace
    // entregada, así que también se puede anular estando entregada.
    const canCancel =
      order.status === "confirmed" || (order.status === "delivered" && order.isCounterSale);
    if (!canCancel) {
        throw new AppError("Estado inválido para cancelar", 400);
    }

    for (const item of order.items) {
      await tx.product.update({
        where: { id: item.productId },
        data: {
          stock: {
            increment: item.quantity,
          },
        },
      });

      await logStockMovement(tx, {
        productId: item.productId,
        delta: item.quantity,
        reason: `Cancelación pedido #${order.id}`,
        userId,
      });
    }

    // Cambiar estado
    await tx.order.update({
      where: { id },
      data: { status: "cancelled" },
    });

    await tx.balanceMovement.create({
      data: {
        userId: order.userId,
        type:"cancellation",
        description: `Cancelacion pedido #${order.id} - reembolso`,
        amount: -Number(order.total),
      },
    });

    // Una venta al público cobrada en el momento: se devuelve también ese cobro, para que
    // el saldo del cliente quede en cero (venta -total, cobro +total, anulación -total).
    if (order.isCounterSale && order.paymentMethod && Number(order.total) > 0) {
      await tx.balanceMovement.create({
        data: {
          userId: order.userId,
          type: "cancellation",
          description: `Devolución del cobro - venta #${order.id} anulada`,
          amount: Number(order.total),
        },
      });
    }

    // Notificar al cliente (los clientes sin acceso no tienen a dónde recibirla)
    if (order.user?.hasAccess !== false) {
      await tx.notification.create({
        data: {
          userId: order.userId,
          message: `Tu orden #${order.id} fue cancelada`,
          orderId: order.id,
        },
      });
    }

    return order;
  }, { timeout: 15000 });
};

// Entrega de un pedido, completa o con faltantes ("salieron 8 de las 10 cajas").
//  - Lo que no se entregó vuelve al stock (restock, por defecto) o se da por perdido.
//  - El total baja a lo entregado (con el mismo descuento del pedido) y la diferencia
//    se descuenta del saldo del cliente con un movimiento propio.
//  - El pedido se marca como entregado en un único paso atómico: si se aprieta
//    "Entregar" dos veces, la segunda falla y no se ajusta el saldo dos veces.
export const deliverOrder = async (orderId, { items: delivered, restock = true } = {}, userId) => {
  const id = Number(orderId);
  if (Number.isNaN(id)) throw new AppError("ID inválido", 400);

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id },
      include: { items: { include: { product: { select: { name: true } } } } },
    });
    if (!order) throw new AppError("Orden no encontrada", 404);
    if (order.status !== "confirmed") {
      throw new AppError("Solo se pueden entregar órdenes confirmadas", 400);
    }

    let plan;
    try {
      plan = planDelivery(order.items, order.total, delivered);
    } catch (e) {
      throw new AppError(e.message, 400);
    }

    const claimed = await tx.order.updateMany({
      where: { id, status: "confirmed" },
      data: {
        status: "delivered",
        deliveredAt: new Date(),
        total: plan.newTotal,
        hasShortage: plan.shortages.length > 0,
      },
    });
    if (claimed.count === 0) throw new AppError("Este pedido ya fue entregado o cancelado", 400);

    for (const line of plan.lines) {
      await tx.orderItem.update({
        where: { id: line.itemId },
        data: { deliveredQuantity: line.delivered, subtotal: line.subtotal },
      });

      if (line.missing > 0 && restock) {
        await tx.product.update({
          where: { id: line.productId },
          data: { stock: { increment: line.missing } },
        });
        await logStockMovement(tx, {
          productId: line.productId,
          delta: line.missing,
          reason: `Faltante pedido #${id} (no se entregó, vuelve al stock)`,
          userId,
        });
      }
    }

    const detail = plan.shortages
      .map((l) => `${l.name}: ${l.delivered} de ${l.ordered}`)
      .join(", ");

    if (plan.adjustment !== 0) {
      await tx.balanceMovement.create({
        data: {
          userId: order.userId,
          type: "delivery_adjustment",
          description: `Faltantes en la entrega del pedido #${id} (${detail})`,
          amount: plan.adjustment,
        },
      });
    }

    await tx.notification.create({
      data: {
        userId: order.userId,
        message: plan.shortages.length
          ? `Tu orden #${id} fue entregada con faltantes (${detail}). Se descontó lo que no llegó.`
          : `Tu orden #${id} fue entregada`,
        orderId: id,
      },
    });

    return {
      orderId: id,
      total: plan.newTotal,
      adjustment: plan.adjustment,
      shortages: plan.shortages,
      restocked: restock,
    };
  }, { timeout: 15000 });
};


export const getOrderByIdForAdmin = async (orderId) => {
  const id = Number(orderId);
  if (Number.isNaN(id)) throw new AppError("ID inválido", 400);

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      user: { select: { 
        id: true, 
        name: true, 
        lastName: true,
        email: true, 
        phone: true,
        dniCuil: true,
        address:true,
      }, 
    },
      items: { 
        include: { 
          product: {
            select:{
              id: true,
              name: true,
              unit: true,
            }, 
          }, 
        },
      },
    },
  });

  if (!order) throw new AppError("Orden no encontrada", 404);
  return { ...order, user: maskCustomer(order.user) };
};

// (opcional) para cliente: solo si es suya
export const getOrderByIdForClient = async (orderId, userId) => {
  const id = Number(orderId);
  if (Number.isNaN(id)) throw new AppError("ID inválido", 400);

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      items: { 
        include: { 
          product: {
            select:{
              id: true,
              name: true,
              unit: true,
            }, 
          }, 
        },
      },
    },
  });

  if (!order) throw new AppError("Orden no encontrada", 404);
  if (order.userId !== userId) throw new AppError("No es tu orden", 403);
  return { ...order, editableUntil: getEditableUntil(order) };
};


export const getOrderPdfForAdmin = async (orderId) => {
  const id = Number(orderId);
  if (Number.isNaN(id)) throw new AppError("ID inválido", 400);

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true, contactEmail: true, phone: true, address: true, dniCuil: true, active: true } },
      items: { include: { product: true } },
    },
  });

  if (!order) throw new AppError("Orden no encontrada", 404);

  return buildOrderPdf(order);
};

export const getOrderPdfForClient = async (orderId, userId) => {
  const id = Number(orderId);
  if (Number.isNaN(id)) throw new AppError("ID inválido", 400);

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true, contactEmail: true, phone: true, address: true, dniCuil: true, active: true } },
      items: { include: { product: true } },
    },
  });

  if (!order) throw new AppError("Orden no encontrada", 404);
  if (order.userId !== userId) throw new AppError("No es tu orden", 403);

  return buildOrderPdf(order);
};

// Remito de un pedido ya entregado (pedido de sucursal o venta al público).
// Con userId, solo si el pedido es de ese cliente (la sucursal baja su propio remito).
export const getOrderRemitoPdf = async (orderId, { userId } = {}) => {
  const id = Number(orderId);
  if (Number.isNaN(id)) throw new AppError("ID inválido", 400);

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true, name: true, lastName: true, legalName: true, dniCuil: true,
          address: true, phone: true, email: true, contactEmail: true,
        },
      },
      items: { include: { product: true } },
    },
  });
  if (!order) throw new AppError("Orden no encontrada", 404);
  if (userId !== undefined && order.userId !== userId) throw new AppError("No es tu orden", 403);
  if (order.status !== "delivered") {
    throw new AppError("El remito está disponible cuando el pedido se entrega", 400);
  }

  return buildRemitoPdf(order);
};

const recalcTotalForOrder = (tx, orderId, userId) => refreshDraftPricing(tx, orderId, userId);

export const removeItemFromDraft = async (orderId, itemId, userId) => {
  const oid = Number(orderId);
  const iid = Number(itemId);
  if (Number.isNaN(oid) || Number.isNaN(iid)) throw new AppError("ID inválido", 400);

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: oid } });
    if (!order) throw new AppError("Orden no encontrada", 404);
    if (order.userId !== userId) throw new AppError("No es tu orden", 403);
    if (order.status !== "draft") throw new AppError("Solo se puede modificar orden draft", 400);

    const item = await tx.orderItem.findUnique({ where: { id: iid } });
    if (!item || item.orderId !== oid) throw new AppError("Item no encontrado", 404);

    await tx.orderItem.delete({ where: { id: iid } });

    await recalcTotalForOrder(tx, oid, userId);
  });
};

export const updateItemQtyFromDraft = async (orderId, itemId, userId, quantity) => {
  const oid = Number(orderId);
  const iid = Number(itemId);
  const q = Number(quantity);

  if (Number.isNaN(oid) || Number.isNaN(iid)) throw new AppError("ID inválido", 400);
  if (!q || q <= 0) throw new AppError("Cantidad inválida", 400);

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: oid } });
    if (!order) throw new AppError("Orden no encontrada", 404);
    if (order.userId !== userId) throw new AppError("No es tu orden", 403);
    if (order.status !== "draft") throw new AppError("Solo se puede modificar orden draft", 400);

    const item = await tx.orderItem.findUnique({ where: { id: iid } });
    if (!item || item.orderId !== oid) throw new AppError("Item no encontrado", 404);

    const product = await tx.product.findUnique({ where: { id: item.productId } });
    if (!product || !product.active) throw new AppError("Producto no disponible", 400);
    if (q > product.stock) throw new AppError(`Stock insuficiente. Disponible: ${product.stock}`, 400);

    await tx.orderItem.update({
      where: { id: iid },
      data: { quantity: q, unitPrice: product.price, subtotal: pricedLine(product, q).subtotal },
    });

    await recalcTotalForOrder(tx, oid, userId);
  });
};

export const deleteDraftOrder = async (orderId, userId) => {
  const oid = Number(orderId);
  if (Number.isNaN(oid)) throw new AppError("ID inválido", 400);

  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: oid },
      include: { items: true },
    });

    if (!order) throw new AppError("Orden no encontrada", 404);
    if (order.userId !== userId) throw new AppError("No es tu orden", 403);
    if (order.status !== "draft") throw new AppError("Solo se puede borrar orden draft", 400);

    // borrar items primero
    await tx.orderItem.deleteMany({ where: { orderId: oid } });
    await tx.order.delete({ where: { id: oid } });
  });
};

// ============ Edición del pedido por el cliente (ventana de tiempo) ============
// Mientras el pedido siga "confirmado" y no haya pasado la ventana (ver
// ORDER_EDIT_WINDOW_MINUTES en utils/payment.js), el cliente puede cambiar productos,
// cantidades, fecha de entrega, comentarios y forma de pago. Todo en una transacción:
// se reajusta el stock, el total y el saldo del cliente (por la diferencia), y se avisa
// al admin. Los productos que ya estaban conservan el precio con el que se pidieron;
// los que se agregan toman el precio actual.
export const editConfirmedOrder = async (orderId, userId, body) => {
  const oid = Number(orderId);
  if (Number.isNaN(oid)) throw new AppError("ID inválido", 400);

  const { items, comments, deliveryDate, clientPaymentMethod } = body;

  // si el mismo producto viene en dos líneas, se suman
  const wanted = new Map();
  for (const it of items ?? []) {
    wanted.set(it.productId, (wanted.get(it.productId) || 0) + it.quantity);
  }
  if (wanted.size === 0) {
    throw new AppError(
      "El pedido necesita al menos un producto. Si querés anularlo, comunicate con el local.",
      400
    );
  }

  let newDelivery;
  if (deliveryDate !== undefined && deliveryDate !== null && deliveryDate !== "") {
    newDelivery = parseDeliveryDate(deliveryDate);
    if (!newDelivery) throw new AppError("Fecha de entrega inválida", 400);
    if (!isDeliveryAfterToday(deliveryDate)) {
      throw new AppError("La fecha de entrega debe ser posterior a hoy", 400);
    }
  }

  if (
    clientPaymentMethod !== undefined &&
    clientPaymentMethod !== null &&
    !PAYMENT_METHOD_IDS.includes(clientPaymentMethod)
  ) {
    throw new AppError("Forma de pago inválida", 400);
  }

  const result = await prisma.$transaction(
    async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: oid },
        include: {
          items: { include: { product: true } },
          user: { select: { id: true, name: true, email: true, discount: true } },
        },
      });

      if (!order) throw new AppError("Orden no encontrada", 404);
      if (order.userId !== userId) throw new AppError("No es tu orden", 403);
      if (order.isCounterSale) throw new AppError("Este pedido no se puede modificar", 400);
      if (order.status === "delivered") throw new AppError("El pedido ya fue entregado y no se puede modificar", 400);
      if (order.status === "cancelled") throw new AppError("El pedido fue cancelado y no se puede modificar", 400);
      if (order.status !== "confirmed") throw new AppError("Solo se puede modificar un pedido confirmado", 400);

      if (!getEditableUntil(order)) {
        throw new AppError(
          `Ya pasaron las ${formatWindow(getEditWindowMinutes())} para modificar el pedido. Comunicate con el local.`,
          400
        );
      }

      const productIds = [...wanted.keys()];
      const products = await tx.product.findMany({ where: { id: { in: productIds } } });
      if (products.length !== productIds.length) throw new AppError("Algún producto no existe", 400);
      const productById = new Map(products.map((p) => [p.id, p]));

      const currentByProduct = new Map(order.items.map((i) => [i.productId, i]));
      const changes = []; // resumen legible de lo que cambió

      // 1) Stock: se aplica solo la diferencia por producto (con condición atómica)
      const applyStock = async (productId, delta, name) => {
        if (delta === 0) return;
        if (delta > 0) {
          const upd = await tx.product.updateMany({
            where: { id: productId, stock: { gte: delta } },
            data: { stock: { decrement: delta } },
          });
          if (upd.count === 0) {
            const fresh = await tx.product.findUnique({ where: { id: productId }, select: { stock: true } });
            throw new AppError(`Stock insuficiente para ${name}. Disponible: ${fresh?.stock ?? 0}`, 400);
          }
        } else {
          await tx.product.update({
            where: { id: productId },
            data: { stock: { increment: -delta } },
          });
        }
        await logStockMovement(tx, { productId, delta: -delta, reason: `Edición pedido #${oid}`, userId });
      };

      // 2) Líneas nuevas y modificadas
      for (const [productId, qty] of wanted) {
        const product = productById.get(productId);
        const cur = currentByProduct.get(productId);
        const oldQty = cur?.quantity ?? 0;
        const delta = qty - oldQty;

        if (delta > 0 && !product.active) {
          throw new AppError(`El producto "${product.name}" no está disponible`, 400);
        }

        await applyStock(productId, delta, product.name);

        if (cur) {
          if (delta !== 0) {
            await tx.orderItem.update({
              where: { id: cur.id },
              data: { quantity: qty, subtotal: roundMoney(qty * cur.unitPrice) },
            });
            changes.push(`${product.name}: ${oldQty} → ${qty}`);
          }
        } else {
          await tx.orderItem.create({
            data: {
              orderId: oid,
              productId,
              quantity: qty,
              ...pricedLine(product, qty), // precio y costo actuales para lo que se agrega
            },
          });
          changes.push(`Agregó ${product.name} x${qty}`);
        }
      }

      // 3) Líneas que se quitaron
      for (const [productId, cur] of currentByProduct) {
        if (wanted.has(productId)) continue;
        await applyStock(productId, -cur.quantity, cur.product?.name ?? `#${productId}`);
        await tx.orderItem.delete({ where: { id: cur.id } });
        changes.push(`Quitó ${cur.product?.name ?? `producto #${productId}`}`);
      }

      // 4) Total nuevo (con el descuento del cliente) y diferencia contra el anterior
      const finalItems = await tx.orderItem.findMany({ where: { orderId: oid } });
      const newTotal = orderTotal(finalItems, order.user?.discount);
      const diff = roundMoney(newTotal - Number(order.total));

      if (Math.abs(diff) >= 0.01) {
        await tx.balanceMovement.create({
          data: {
            userId: order.userId,
            type: "order_edit",
            description: `Pedido #${oid} modificado por el cliente`,
            amount: diff,
          },
        });
      }

      // 5) Datos del pedido
      const data = { total: newTotal, editedAt: new Date(), editCount: { increment: 1 } };
      if (comments !== undefined) {
        const c = String(comments ?? "");
        if (c !== (order.comments ?? "")) changes.push("Cambió los comentarios");
        data.comments = c;
      }
      if (newDelivery) {
        const prev = order.deliveryDate ? new Date(order.deliveryDate).toISOString().slice(0, 10) : null;
        if (newDelivery.toISOString().slice(0, 10) !== prev) changes.push("Cambió la fecha de entrega");
        data.deliveryDate = newDelivery;
      }
      if (clientPaymentMethod !== undefined && clientPaymentMethod !== null) {
        if (clientPaymentMethod !== order.clientPaymentMethod) changes.push(`Forma de pago: ${clientPaymentMethod}`);
        data.clientPaymentMethod = clientPaymentMethod;
      }

      const updated = await tx.order.update({
        where: { id: oid },
        data,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, dniCuil: true, address: true } },
          items: { include: { product: true } },
        },
      });

      // 6) Aviso a los admins
      const admins = await tx.user.findMany({
        where: { role: "admin", active: true },
        select: { id: true, email: true, receiveOrderEmails: true },
      });
      for (const admin of admins) {
        await tx.notification.create({
          data: {
            userId: admin.id,
            message: `El cliente modificó el pedido #${oid}`,
            orderId: oid,
          },
        });
      }

      return { order: updated, admins, changes };
    },
    { timeout: 15000 }
  );

  // PDF + mail a los admins con el pedido actualizado (fuera de la transacción;
  // si falla el mail no se rompe nada)
  void (async () => {
    try {
      const adminEmails = result.admins
        .filter((a) => a.receiveOrderEmails)
        .map((a) => a.email)
        .filter(Boolean);
      if (adminEmails.length === 0) return;

      const pdfBuffer = await buildOrderPdf(result.order);
      const list = result.changes.length
        ? `<ul>${result.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}</ul>`
        : "";
      await sendOrderEmail({
        to: adminEmails.join(","),
        subject: `✏️ Pedido #${oid} MODIFICADO - ${oneLine(result.order.user?.name ?? "Cliente")}`,
        html: `
          <div style="font-family: Arial, sans-serif;">
            <h2>El cliente modificó un pedido</h2>
            <p><b>Pedido:</b> #${oid}</p>
            <p><b>Cliente:</b> ${escapeHtml(result.order.user?.name ?? "-")}</p>
            ${list}
            <p>Adjunto va el PDF con el pedido actualizado.</p>
          </div>
        `,
        replyTo: result.order.user?.email,
        pdfBuffer,
        filename: `pedido-${oid}.pdf`,
      });
    } catch (e) {
      console.error("No se pudo enviar el mail del pedido modificado:", e);
    }
  })();

  return { ...result.order, editableUntil: getEditableUntil(result.order) };
};
