"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

// Paginado de listas: "Anterior · 1 2 3 … 9 · Siguiente". Si hay una sola página no se
// muestra nada.
export default function Pagination({
  page,
  totalPages,
  onChange,
  total,
  pageSize,
  className = "",
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  total?: number; // si se pasa, muestra "11–20 de 57"
  pageSize?: number;
  className?: string;
}) {
  if (totalPages <= 1) return null;

  // páginas visibles: la primera, la última y las vecinas de la actual
  const pages: (number | "…")[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) pages.push(p);
    else if (pages[pages.length - 1] !== "…") pages.push("…");
  }

  const btn =
    "inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-sm font-medium transition disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <nav
      aria-label="Paginado"
      className={`flex flex-wrap items-center justify-between gap-3 ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      {total !== undefined && pageSize ? (
        <span className="text-sm text-gray-600">
          {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} de {total}
        </span>
      ) : (
        <span className="text-sm text-gray-600">
          Página {page} de {totalPages}
        </span>
      )}

      <div className="flex items-center gap-1">
        <button
          type="button"
          className={`${btn} border-gray-300 bg-white text-gray-700 hover:bg-gray-50`}
          onClick={() => onChange(page - 1)}
          disabled={page <= 1}
          aria-label="Página anterior"
        >
          <ChevronLeft size={16} />
        </button>
        {pages.map((p, i) =>
          p === "…" ? (
            <span key={`gap-${i}`} className="px-1 text-gray-400">
              …
            </span>
          ) : (
            <button
              type="button"
              key={p}
              onClick={() => onChange(p)}
              aria-current={p === page ? "page" : undefined}
              className={`${btn} ${
                p === page
                  ? "border-amber-500 bg-amber-500 text-gray-950"
                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          className={`${btn} border-gray-300 bg-white text-gray-700 hover:bg-gray-50`}
          onClick={() => onChange(page + 1)}
          disabled={page >= totalPages}
          aria-label="Página siguiente"
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </nav>
  );
}
