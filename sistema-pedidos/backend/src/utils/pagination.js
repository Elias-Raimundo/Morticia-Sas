// Paginado desde el servidor: ?page=1&pageSize=7
// Devuelve { page, pageSize, skip, take } con valores seguros (enteros, con tope).
export const parsePagination = (query = {}, { defaultSize = 20, maxSize = 100 } = {}) => {
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const rawSize = Math.floor(Number(query.pageSize)) || defaultSize;
  const pageSize = Math.min(Math.max(1, rawSize), maxSize);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
};

// Respuesta estándar de una lista paginada
export const paged = (items, total, { page, pageSize }) => ({
  items,
  total,
  page,
  pageSize,
  totalPages: Math.max(1, Math.ceil(total / pageSize)),
});
