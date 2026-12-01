"use client";

import { useState } from "react";

export type MarginBucket = {
  revenue: number;
  cost: number;
  profit: number;
  revenueWithoutCost: number;
  marginPercent: number | null;
};

export type Margins = {
  totals: MarginBucket;
  byProduct: (MarginBucket & { productId: number; productName: string; units: number })[];
  byClient: (MarginBucket & { userId: number; name: string })[];
  byMonth: (MarginBucket & { month: string })[];
};

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const money = (n: number) => `$${Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`);
const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};

type View = "producto" | "cliente" | "mes";

export default function MarginSummary({ margins }: { margins: Margins }) {
  const [view, setView] = useState<View>("producto");
  const { totals } = margins;

  const rows =
    view === "producto"
      ? margins.byProduct.map((r) => ({ key: `p${r.productId}`, label: r.productName, ...r }))
      : view === "cliente"
        ? margins.byClient.map((r) => ({ key: `c${r.userId}`, label: r.name, ...r }))
        : margins.byMonth.map((r) => ({ key: r.month, label: monthLabel(r.month), ...r }));

  const tabClass = (active: boolean) =>
    `rounded-xl px-3 py-1.5 text-sm font-semibold transition ${
      active ? "bg-amber-500 text-gray-950" : "border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
    }`;

  const profitClass = (n: number) => (n < 0 ? "text-red-600" : "text-gray-900");

  return (
    <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b bg-gray-50">
        <h2 className="font-semibold text-gray-900">Ganancia</h2>
        <p className="text-sm text-gray-600">
          Venta neta (con descuentos) menos el costo de cada producto al momento de la venta
        </p>
      </div>

      <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Venta neta", value: money(totals.revenue) },
          { label: "Costo de lo vendido", value: money(totals.cost) },
          { label: "Ganancia bruta", value: money(totals.profit), cls: profitClass(totals.profit) },
          { label: "Margen", value: pct(totals.marginPercent) },
        ].map((c) => (
          <div key={c.label} className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
            <p className="text-sm text-gray-600">{c.label}</p>
            <p className={`mt-1 text-2xl font-bold ${c.cls ?? "text-gray-900"}`}>{c.value}</p>
          </div>
        ))}
      </div>

      {totals.revenueWithoutCost > 0 && (
        <p className="mx-5 mb-4 rounded-xl bg-gray-100 px-3 py-2 text-sm text-gray-700">
          {money(totals.revenueWithoutCost)} de venta no tiene costo registrado (pedidos confirmados antes de
          esta actualización, o productos sin costo cargado) y no entra en el cálculo de la ganancia ni del margen.
        </p>
      )}

      <div className="flex gap-2 px-5 pb-4">
        <button type="button" className={tabClass(view === "producto")} onClick={() => setView("producto")}>
          Por producto
        </button>
        <button type="button" className={tabClass(view === "cliente")} onClick={() => setView("cliente")}>
          Por cliente
        </button>
        <button type="button" className={tabClass(view === "mes")} onClick={() => setView("mes")}>
          Por mes
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="p-6 text-gray-500">No hay ventas para este período.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-y bg-amber-50 text-gray-700">
                <th className="px-5 py-3 text-left font-semibold">
                  {view === "producto" ? "Producto" : view === "cliente" ? "Cliente" : "Mes"}
                </th>
                <th className="px-3 py-3 text-right font-semibold">Venta neta</th>
                <th className="px-3 py-3 text-right font-semibold">Costo</th>
                <th className="px-3 py-3 text-right font-semibold">Ganancia</th>
                <th className="px-5 py-3 text-right font-semibold">Margen</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b">
                  <td className="px-5 py-3 font-medium text-gray-900">
                    {r.label}
                    {r.revenueWithoutCost > 0 && (
                      <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-normal text-gray-600">
                        {money(r.revenueWithoutCost)} sin costo
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right text-gray-700">{money(r.revenue)}</td>
                  <td className="px-3 py-3 text-right text-gray-700">{money(r.cost)}</td>
                  <td className={`px-3 py-3 text-right font-semibold ${profitClass(r.profit)}`}>{money(r.profit)}</td>
                  <td className="px-5 py-3 text-right text-gray-700">{pct(r.marginPercent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
