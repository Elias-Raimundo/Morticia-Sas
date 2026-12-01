"use client";

import OrderCard from "./OrderCard";
import Pagination from "@/components/ui/Pagination";
import { usePagination } from "@/lib/usePagination";

// de a 12 pedidos (4 filas de 3 en pantallas grandes)
const PAGE_SIZE = 12;

export default function OrderList({
  orders,
  isAdmin,
  onChanged,
  onOpen,
  resetKey = "",
}: {
  orders: any[];
  resetKey?: string; // al cambiar (filtros), vuelve a la página 1
  isAdmin: boolean;
  onChanged?: () => void;
  onOpen: (id: number) => void;
}) {
  const safeOrders = Array.isArray(orders) ? orders : [];
  const pg = usePagination(safeOrders, PAGE_SIZE, [resetKey]);

  if (safeOrders.length === 0) {
    return (
      <div className="bg-white p-6 rounded-xl shadow text-gray-500">
        No hay pedidos todavía.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {pg.items.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            isAdmin={isAdmin}
            onChanged={onChanged}
            onOpen={onOpen}
          />
        ))}
      </div>
      <Pagination
        page={pg.page}
        totalPages={pg.totalPages}
        total={pg.total}
        pageSize={PAGE_SIZE}
        onChange={(p) => {
          pg.setPage(p);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    </div>
  );
}