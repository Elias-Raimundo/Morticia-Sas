import { useState } from "react";

// Paginado de una lista que ya está cargada completa (con sus filtros aplicados).
//   const pg = usePagination(filtrados, 10, [busqueda, filtro]);
//   pg.items.map(...)  +  <Pagination page={pg.page} totalPages={pg.totalPages} onChange={pg.setPage} />
// resetOn: cuando cambia algo de esto (búsqueda, filtros) se vuelve a la página 1.
export function usePagination<T>(items: T[], pageSize: number, resetOn: unknown[] = []) {
  const [page, setPage] = useState(1);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // volver a la página 1 cuando cambian los filtros (se compara en el render, como
  // recomienda React, en vez de usar un efecto)
  const resetKey = JSON.stringify(resetOn);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    setPage(1);
  }

  // si la lista se achica (se borró algo, cambió un filtro), no quedar en una página vacía
  const current = Math.min(page, totalPages);

  const goTo = (p: number) => {
    setPage(Math.min(Math.max(1, p), totalPages));
  };

  return {
    page: current,
    totalPages,
    total,
    pageSize,
    setPage: goTo,
    items: items.slice((current - 1) * pageSize, current * pageSize),
  };
}
