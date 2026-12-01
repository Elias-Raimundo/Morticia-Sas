import prisma from "../prisma.js";
import { AppError } from "../utils/AppError.js";
import { supabase } from "../utils/supabaseClient.js";
import { logProductChange } from "../utils/history.js";

// Stock mínimo propio: vacío/null = usa el mínimo general. Entero >= 0.
const parseMinStock = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new AppError("Stock mínimo inválido", 400);
  return n;
};

export const listActiveProducts = async () => {
  return prisma.product.findMany({
    where: { active: true },
    select: {
      id: true,
      name: true,
      unit: true,
      price: true,
      active: true,
      createdAt: true,
      stock: true,
      categoryId: true,
      category: true,
      imageUrl: true,
      // internalPrice queda afuera a propósito
    },
    orderBy: { name: "asc" },
  });
};

export const listAllProductsAdmin = async () => {
  return prisma.product.findMany({
    include: {
      category: true,
    },
    orderBy: { 
      name: "asc" },
  });
};


export const createProduct = async (
  { name, unit, price, internalPrice, stock, categoryId, minStock },
  userId
) => {
  const finalMinStock = parseMinStock(minStock) ?? null;
  if (!name || !unit) throw new AppError("Datos inválidos", 400);
  if (price == null || Number(price) <= 0) {
    throw new AppError("Precio inválido", 400);
  }
  if (stock == null || Number(stock) < 0) {
    throw new AppError("Stock inválido", 400);
  }

  if (internalPrice != null && Number(internalPrice) < 0) {
    throw new AppError("Precio interno inválido", 400);
  }

  let finalCategoryId = null;

  if (categoryId != null) {
    const catId = Number(categoryId);
    if (Number.isNaN(catId)) {
      throw new AppError("categoryId inválido", 400);
    }

    const categoryExists = await prisma.category.findUnique({
      where: { id: catId },
    });

    if (!categoryExists) {
      throw new AppError("Categoría no encontrada", 400);
    }

    finalCategoryId = catId;
  }

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        name: name.trim(),
        unit: unit.trim(),
        price: Number(price),
        internalPrice:
          internalPrice != null ? Number(internalPrice) : null,
        stock: Number(stock),
        minStock: finalMinStock,
        categoryId: finalCategoryId,
        active: true,
      },
    });

    for (const field of ["price", "internalPrice", "stock"]) {
      await logProductChange(tx, {
        productId: product.id,
        productName: product.name,
        field,
        oldValue: null,
        newValue: product[field],
        reason: "Alta de producto",
        userId,
      });
    }

    return product;
  });
};



export const updateProduct = async (id, data, userId) => {
  const productId = Number(id);
  if (Number.isNaN(productId)) throw new AppError("ID inválido", 400);

  const exists = await prisma.product.findUnique({ where: { id: productId } });
  if (!exists) throw new AppError("Producto no encontrado", 404);

  const payload = {};

  if (data.name != null) payload.name = String(data.name).trim();
  if (data.unit != null) payload.unit = String(data.unit).trim();

  if (data.stock != null) {
    const s = Number(data.stock);
    if (Number.isNaN(s) || s < 0) throw new AppError("Stock inválido", 400);
    payload.stock = s;
  }

  if (data.price != null) {
    const p = Number(data.price);
    if (Number.isNaN(p) || p <= 0) throw new AppError("Precio inválido", 400);
    payload.price = p;
  }

  if (data.internalPrice !== undefined) {
    if (data.internalPrice === null) {
      payload.internalPrice = null;
    } else {
      const ip = Number(data.internalPrice);
      if (Number.isNaN(ip) || ip < 0) throw new AppError("Precio interno inválido", 400);
      payload.internalPrice = ip;
    }
  }

  if (data.active != null) payload.active = Boolean(data.active);

  const minStock = parseMinStock(data.minStock);
  if (minStock !== undefined) payload.minStock = minStock;

  if (data.categoryId !== undefined) {
    if (data.categoryId === null) {
      payload.categoryId = null;
    } else {
      const catId = Number(data.categoryId);
      if (Number.isNaN(catId)) throw new AppError("categoryId inválido", 400);

      const categoryExists = await prisma.category.findUnique({
        where: { id: catId },
      });

      if (!categoryExists) throw new AppError("Categoría no encontrada", 400);
      payload.categoryId = catId;
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id: productId },
      data: payload,
      include: { category: true },
    });

    for (const field of ["price", "internalPrice", "stock"]) {
      if (field in payload) {
        await logProductChange(tx, {
          productId,
          productName: updated.name,
          field,
          oldValue: exists[field],
          newValue: updated[field],
          reason: "Edición manual",
          userId,
        });
      }
    }

    // Registrar cambios de estado
    if ("active" in payload) {
      await logProductChange(tx, {
        productId,
        productName: updated.name,
        field: "active",
        oldValue: exists.active ? 1 : 0,
        newValue: updated.active ? 1 : 0,
        reason: "Cambio de estado manual",
        userId,
      });
    }

    return updated;
  });
};


// Historial de precios y stock de un producto (más nuevo primero)
export const getProductHistory = async (id, { field, limit } = {}) => {
  const productId = Number(id);
  if (Number.isNaN(productId)) throw new AppError("ID inválido", 400);

  const take = Math.min(Math.max(Number(limit) || 200, 1), 500);

  return prisma.productHistory.findMany({
    where: {
      productId,
      ...(field && ["price", "internalPrice", "stock", "active"].includes(field)
        ? { field }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take,
  });
};


export const getCapitalTotal = async () => {
  const products = await prisma.product.findMany({
    where: { active: true },
    select: { internalPrice: true, stock: true, price: true, name: true },
  });

  let capitalTotal = 0;
  let saleTotal = 0;

  const detail = products.map((p) => {
    const costSubtotal = (p.internalPrice ?? 0) * p.stock;
    const saleSubtotal = p.price * p.stock;
    capitalTotal += costSubtotal;
    saleTotal += saleSubtotal;

    return {
      name: p.name,
      stock: p.stock,
      internalPrice: p.internalPrice,
      price: p.price,
      costSubtotal,
      saleSubtotal,
    };
  });

  return {
    capitalTotal,
    saleTotal,
    margin: saleTotal - capitalTotal,
    activeProductsCount: products.length,
    detail,
  };
};


export const deleteProduct = async (id, userId) => {
  const productId = Number(id);

  if (Number.isNaN(productId)) {
    throw new AppError("ID inválido", 400);
  }

  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({
      where: { id: productId },
    });

    if (!product) {
      throw new AppError("Producto no encontrado", 404);
    }

    if (!product.active) {
      throw new AppError("El producto ya está desactivado", 409);
    }

    await tx.product.update({
      where: { id: productId },
      data: { active: false },
    });

    await logProductChange(tx, {
      productId: product.id,
      productName: product.name,
      field: "active",
      oldValue: 1,
      newValue: 0,
      reason: "Eliminación de producto (desactivación)",
      userId,
    });

    return {
      message: "Producto desactivado correctamente",
    };
  });
};


export const uploadProductImage = async (id, file) => {
  const productId = Number(id);
  if (Number.isNaN(productId)) throw new AppError("ID inválido", 400);

  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) throw new AppError("Producto no encontrado", 404);

  const ext = file.originalname.split(".").pop();
  const fileName = `product-${productId}-${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from("product-images")
    .upload(fileName, file.buffer, {
      contentType: file.mimetype,
      upsert: false,
    });

  if (uploadError) {
    throw new AppError("Error subiendo la imagen", 500);
  }

  const { data: publicUrlData } = supabase.storage
    .from("product-images")
    .getPublicUrl(fileName);

  // Si el producto ya tenía una foto anterior, la borramos para no acumular basura en el storage
  if (product.imageUrl) {
    const oldFileName = product.imageUrl.split("/").pop();
    await supabase.storage.from("product-images").remove([oldFileName]).catch(() => {});
  }

  return prisma.product.update({
    where: { id: productId },
    data: { imageUrl: publicUrlData.publicUrl },
    include: { category: true },
  });
};

// Auditoría global de precios y stock (todos los productos), con filtros
// Auditoría, paginada desde el servidor (antes traía solo los últimos 300 cambios y los
// más viejos no se podían ver).
export const getAllProductHistory = async ({ search, field, source, from, to, skip = 0, take = 50 } = {}) => {
  const where = {};
  if (search && String(search).trim()) {
    where.productName = { contains: String(search).trim(), mode: "insensitive" };
  }
  if (field && ["price", "internalPrice", "stock", "active"].includes(field)) {
    where.field = field;
  }
  if (source && String(source).trim()) where.source = String(source);

  if (from || to) {
    where.createdAt = {};
    if (from) {
      const d = new Date(`${from}T00:00:00-03:00`); // día argentino, no del servidor (UTC)
      if (Number.isNaN(d.getTime())) throw new AppError("Fecha 'desde' inválida", 400);
      where.createdAt.gte = d;
    }
    if (to) {
      const d = new Date(`${to}T23:59:59.999-03:00`);
      if (Number.isNaN(d.getTime())) throw new AppError("Fecha 'hasta' inválida", 400);
      where.createdAt.lte = d;
    }
  }

  const [items, total] = await Promise.all([
    prisma.productHistory.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take,
    }),
    prisma.productHistory.count({ where }),
  ]);
  return { items, total };
};
