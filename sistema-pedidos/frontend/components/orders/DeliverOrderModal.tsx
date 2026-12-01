"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { downloadOrderRemito } from "@/lib/remito";

export type DeliverItem = {
  id: number;
  quantity: number;
  unitPrice?: number;
  subtotal?: number;
  product?: { name: string; unit?: string } | null;
};

const money = (n: number) => `$${Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

// Entrega de un pedido: por defecto todo lo pedido. Si algo salió incompleto
// ("8 de 10 cajas"), se corrige la cantidad y el saldo del cliente se ajusta solo.
export default function DeliverOrderModal({
  orderId,
  clientName,
  total,
  items,
  onClose,
  onDelivered,
}: {
  orderId: number | string;
  clientName: string;
  total: number;
  items: DeliverItem[];
  onClose: () => void;
  onDelivered: () => void;
}) {
  const [qty, setQty] = useState<Record<number, string>>(() =>
    Object.fromEntries(items.map((it) => [it.id, String(it.quantity)]))
  );
  const [restock, setRestock] = useState(true);
  const [saving, setSaving] = useState(false);

  // mismo cálculo que el servidor: se conserva el descuento del pedido
  const preview = useMemo(() => {
    const gross = items.reduce((acc, it) => acc + Number(it.subtotal ?? it.quantity * (it.unitPrice ?? 0)), 0);
    const factor = gross > 0 ? Number(total) / gross : 1;
    let newGross = 0;
    let invalid = false;
    let missingUnits = 0;
    let deliveredUnits = 0;
    for (const it of items) {
      const raw = qty[it.id];
      const n = Number(raw);
      if (raw === "" || !Number.isInteger(n) || n < 0 || n > it.quantity) invalid = true;
      const d = Number.isInteger(n) ? Math.min(Math.max(n, 0), it.quantity) : it.quantity;
      newGross += d * Number(it.unitPrice ?? 0);
      missingUnits += it.quantity - d;
      deliveredUnits += d;
    }
    const newTotal = Math.round(newGross * factor * 100) / 100;
    return { newTotal, diff: Math.round((newTotal - Number(total)) * 100) / 100, invalid, missingUnits, deliveredUnits };
  }, [items, qty, total]);

  const submit = async () => {
    if (preview.invalid) return toast.error("Revisá las cantidades: entre 0 y lo pedido, sin decimales.");
    if (preview.deliveredUnits === 0) return toast.error("No sale ningún producto: si el pedido no se entrega, cancelalo.");

    const changed = items
      .filter((it) => Number(qty[it.id]) !== it.quantity)
      .map((it) => ({ itemId: it.id, deliveredQuantity: Number(qty[it.id]) }));

    setSaving(true);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/deliver`, {
        method: "PATCH",
        body: JSON.stringify(changed.length ? { items: changed, restock } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "No se pudo registrar la entrega");
        return;
      }
      // el remito sale con lo realmente entregado, para imprimirlo y mandarlo con la mercadería
      toast.success(data?.message || "Pedido entregado", {
        duration: 15000,
        action: {
          label: "Bajar remito",
          onClick: () => {
            downloadOrderRemito(orderId, true).catch((e) =>
              toast.error(e instanceof Error ? e.message : "No se pudo generar el remito")
            );
          },
        },
      });
      onDelivered();
    } catch {
      toast.error("Error de red");
    } finally {
      setSaving(false);
    }
  };

  // Se dibuja directo en <body> (portal): adentro de la tarjeta del pedido quedaba
  // recortada, porque la tarjeta se mueve al pasar el mouse y eso "encierra" a la ventana.
  // stopPropagation: aunque se dibuje afuera, React sigue pasando los eventos a la
  // tarjeta, y un clic o un Enter acá abrirían el detalle del pedido.
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="border-b p-5">
          <h2 className="text-lg font-bold text-gray-900">Entregar pedido #{orderId}</h2>
          <p className="text-sm text-gray-600">
            {clientName}. Si algo no salió completo, corregí la cantidad entregada.
          </p>
        </div>

        <div className="overflow-y-auto p-5">
          <div className="overflow-hidden rounded-xl border">
            <div className="grid grid-cols-12 bg-gray-100 p-3 text-xs font-semibold text-gray-700">
              <div className="col-span-6">Producto</div>
              <div className="col-span-3 text-right">Pedido</div>
              <div className="col-span-3 text-right">Entregado</div>
            </div>
            {items.map((it) => {
              const n = Number(qty[it.id]);
              const short = Number.isInteger(n) && n < it.quantity;
              return (
                <div key={it.id} className={`grid grid-cols-12 items-center gap-2 border-t p-3 text-sm ${short ? "bg-amber-50" : ""}`}>
                  <div className="col-span-6 font-medium text-gray-900">
                    {it.product?.name ?? `Producto #${it.id}`}
                    {short && <span className="block text-xs font-normal text-amber-800">Faltan {it.quantity - n}</span>}
                  </div>
                  <div className="col-span-3 text-right text-gray-700">{it.quantity}</div>
                  <div className="col-span-3 flex justify-end">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={it.quantity}
                      step={1}
                      value={qty[it.id]}
                      onChange={(e) => setQty((prev) => ({ ...prev, [it.id]: e.target.value }))}
                      className="w-20 rounded-md border border-gray-300 bg-white px-2 py-1 text-right text-gray-900"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {preview.missingUnits > 0 && (
            <div className="mt-4 space-y-3">
              <label className="flex items-start gap-2 text-sm text-gray-800">
                <input
                  type="checkbox"
                  checked={restock}
                  onChange={(e) => setRestock(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Devolver al stock lo que no se entregó
                  <span className="block text-xs text-gray-500">
                    Destildalo si la mercadería no está (rota, vencida o no estaba en el depósito).
                  </span>
                </span>
              </label>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Total del pedido: {money(total)} → <b>{money(preview.newTotal)}</b>
                <span className="block">Se descuentan {money(-preview.diff)} del saldo del cliente.</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t p-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Volver
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Entregando..." : preview.missingUnits > 0 ? "Entregar con faltantes" : "Entregar todo"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
