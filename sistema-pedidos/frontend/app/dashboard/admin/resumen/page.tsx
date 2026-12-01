"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import PurchasesSummary from "@/components/summary/PurchasesSummary";
import MarginSummary, { type Margins } from "@/components/summary/MarginSummary";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { ChartSkeleton, ListSkeleton } from "@/components/ui/Skeleton";

type ProductStat = {
  productId: number;
  productName: string;
  unitsSold: number;
  totalSold: number;
};

type SalesByDay = {
  date: string;
  total: number;
  orders: number;
};

type StatsResponse = {
  margins?: Margins;
  byPaymentMethod?: {
    efectivo: number;
    transferencia: number;
    qr: number;
    otros: number;
    sinEspecificar: number;
  };
  products: ProductStat[];
  salesByDay: SalesByDay[];
  ordersCount: number;
  activeClients: number;
  averageTicket: number;
};

function SalesSummary() {
  const [range, setRange] = useState("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async (customUrl?: string) => {
    setLoading(true);
    try {
      const url = customUrl ?? `/api/stats/admin/products?range=${range}`;
      const res = await apiFetch(url);
      const json = await res.json().catch(() => null);

      if (!res.ok) {
        throw new Error(json?.error || "No se pudo cargar el resumen");
      }

      setData(json);
    } catch (error) {
      console.error(error);
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (range !== "custom") {
      load();
    }
  }, [range]);

  const applyCustomFilter = () => {
    if (!from || !to) return;
    load(`/api/stats/admin/products?from=${from}&to=${to}`);
  };

  const totalUnits =
    data?.products?.reduce((acc, p) => acc + Number(p.unitsSold || 0), 0) ?? 0;

  const totalAmount =
    data?.products?.reduce((acc, p) => acc + Number(p.totalSold || 0), 0) ?? 0;

  const totalProducts = data?.products?.length ?? 0;

  const ordersCount = data?.ordersCount ?? 0;
  const activeClients = data?.activeClients ?? 0;
  const averageTicket = data?.averageTicket ?? 0;

  const formatLocalDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  const localDate = new Date(year, month - 1, day);

  return localDate.toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
  });
};

const formatLocalDateFull = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  const localDate = new Date(year, month - 1, day);

  return localDate.toLocaleDateString("es-AR");
};

  return (
    <div className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-white p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="rounded-2xl border border-amber-200 bg-white shadow-sm overflow-hidden">
          <div className="h-2 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500" />
          <div className="p-5 md:p-6">
            <h1 className="text-2xl md:text-3xl font-bold text-gray-900">
              Resumen de ventas
            </h1>
            <p className="mt-1 text-sm text-gray-600">
              Consultá productos vendidos y totales por período
            </p>
          </div>
        </div>

        {/* Filtros */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Período
                </label>
                <select
                  value={range}
                  onChange={(e) => setRange(e.target.value)}
                  className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                >
                  <option value="week">Última semana</option>
                  <option value="month">Último mes</option>
                  <option value="custom">Personalizado</option>
                </select>
              </div>

              {range === "custom" && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Desde
                    </label>
                    <input
                      type="date"
                      value={from}
                      onChange={(e) => setFrom(e.target.value)}
                      className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Hasta
                    </label>
                    <input
                      type="date"
                      value={to}
                      onChange={(e) => setTo(e.target.value)}
                      className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={applyCustomFilter}
                    className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-gray-950 hover:bg-amber-600 transition"
                  >
                    Aplicar
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Tarjetas */}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-5">
            <p className="text-sm text-gray-500">Total facturado</p>
            <p className="mt-2 text-3xl font-bold text-gray-900">
              ${Number(totalAmount).toLocaleString()}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-5">
            <p className="text-sm text-gray-500">Unidades vendidas</p>
            <p className="mt-2 text-3xl font-bold text-gray-900">
              {Number(totalUnits).toLocaleString()}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-5">
            <p className="text-sm text-gray-500">Productos con ventas</p>
            <p className="mt-2 text-3xl font-bold text-gray-900">
              {Number(totalProducts).toLocaleString()}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-5">
            <p className="text-sm text-gray-500">Pedidos del período</p>
            <p className="mt-2 text-3xl font-bold text-gray-900">
              {Number(ordersCount).toLocaleString()}
            </p>
          </div>
        </div>

        {/* Cobros por forma de pago */}
        {data?.byPaymentMethod && (
          <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-5 space-y-4">
            <div>
              <h2 className="font-semibold text-gray-900">Por forma de pago</h2>
              <p className="text-sm text-gray-600">
                Ventas al público: cómo se cobró. Pedidos de clientes: la forma que eligió el cliente.
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {[
                { label: "Efectivo", value: data.byPaymentMethod.efectivo },
                { label: "Transferencia", value: data.byPaymentMethod.transferencia },
                { label: "QR", value: data.byPaymentMethod.qr },
              ].map((c) => (
                <div key={c.label} className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                  <p className="text-sm text-gray-600">{c.label}</p>
                  <p className="mt-1 text-2xl font-bold text-gray-900">
                    ${Number(c.value).toLocaleString("es-AR", { maximumFractionDigits: 0 })}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 text-sm">
              <span className="rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700">
                Otras formas: ${Number(data.byPaymentMethod.otros).toLocaleString("es-AR", { maximumFractionDigits: 0 })}
              </span>
              <span className="rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700">
                Sin especificar / a cuenta: ${Number(data.byPaymentMethod.sinEspecificar).toLocaleString("es-AR", { maximumFractionDigits: 0 })}
              </span>
            </div>
          </div>
        )}

        {/* Ganancia */}
        {!loading && data?.margins && <MarginSummary margins={data.margins} />}

        {/* Productos vendidos */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b bg-gray-50">
            <h2 className="font-semibold text-gray-900">Productos vendidos</h2>
            <p className="text-sm text-gray-600">
              Detalle agrupado por producto
            </p>
          </div>

          {loading ? (
            <ListSkeleton className="p-6" />
          ) : !data || !data.products?.length ? (
            <div className="p-6 text-gray-500">
              No hay ventas para este período.
            </div>
          ) : (
            <>
              {/* Mobile */}
              <div className="divide-y md:hidden">
                {data.products.map((product) => (
                  <div key={product.productId} className="p-4 space-y-2">
                    <div className="font-semibold text-gray-900">
                      {product.productName}
                    </div>

                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500">Unidades</span>
                      <span className="text-gray-900 font-medium">
                        {Number(product.unitsSold).toLocaleString()}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500">Facturado</span>
                      <span className="text-gray-900 font-semibold">
                        ${Number(product.totalSold).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop */}
              <div className="hidden md:block overflow-x-auto">
                <div className="min-w-[650px]">
                  <div className="grid grid-cols-12 gap-2 px-5 py-3 border-b bg-amber-50 text-sm font-semibold text-gray-700">
                    <div className="col-span-6">Producto</div>
                    <div className="col-span-3 text-right">Unidades</div>
                    <div className="col-span-3 text-right">Facturado</div>
                  </div>

                  {data.products.map((product) => (
                    <div
                      key={product.productId}
                      className="grid grid-cols-12 gap-2 px-5 py-3 border-b text-sm items-center"
                    >
                      <div className="col-span-6 font-medium text-gray-900">
                        {product.productName}
                      </div>

                      <div className="col-span-3 text-right text-gray-700">
                        {Number(product.unitsSold).toLocaleString()}
                      </div>

                      <div className="col-span-3 text-right font-semibold text-gray-900">
                        ${Number(product.totalSold).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Gráfico */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-5">
          <div className="mb-4">
            <h2 className="font-semibold text-gray-900">Ventas por día</h2>
            <p className="text-sm text-gray-600">
              Evolución del período seleccionado
            </p>
          </div>

          {loading ? (
            <ChartSkeleton />
          ) : !data?.salesByDay?.length ? (
            <div className="p-6 text-gray-500">
              No hay datos para mostrar en el gráfico.
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.salesByDay}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(value) => formatLocalDate(value)}
                  />
                  <YAxis />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#fff",
                      borderRadius: "12px",
                      border: "1px solid #e5e7eb",
                    }}
                    labelStyle={{
                      color: "#000", // 🔥 más oscuro (gris-900)
                      fontWeight: 700,
                    }}
                    itemStyle={{
                      color: "#374151",
                    }}
                    formatter={(value) =>
                      `$${Number(value).toLocaleString()}`
                    }
                    labelFormatter={(label) =>
                      formatLocalDateFull(label)}
                    
                  />
                  <Line
                    type="monotone"
                    dataKey="total"
                    strokeWidth={3}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Pestañas: Resumen de ventas (el de siempre) y Resumen de compras (facturas de proveedores)
export default function AdminResumenPage() {
  const [tab, setTab] = useState<"ventas" | "compras">("ventas");

  const tabClass = (active: boolean) =>
    `rounded-xl px-4 py-2 text-sm font-semibold transition ${
      active
        ? "bg-amber-500 text-gray-950 shadow-sm"
        : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
    }`;

  return (
    <div>
      <div className="bg-amber-50 px-4 pt-4 md:px-6 md:pt-6">
        <div className="mx-auto flex max-w-6xl gap-2">
          <button type="button" onClick={() => setTab("ventas")} className={tabClass(tab === "ventas")}>
            Ventas
          </button>
          <button type="button" onClick={() => setTab("compras")} className={tabClass(tab === "compras")}>
            Compras
          </button>
        </div>
      </div>

      {tab === "ventas" ? <SalesSummary /> : <PurchasesSummary />}
    </div>
  );
}
