"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { apiFetch } from "@/lib/api";
import { toast } from "sonner";
import { formatCountdown, useCountdown } from "@/lib/useCountdown";
import EditConfirmedOrderModal from "./EditConfirmedOrderModal";
import { PAYMENT_LABELS } from "./PaymentMethodPicker";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { MessageCircle, Pencil } from "lucide-react";
import { sharePdfOrWhatsapp } from "@/lib/whatsapp";
import { ListSkeleton } from "@/components/ui/Skeleton";

type Item = {
  id: number;
  productId: number;
  quantity: number;
  deliveredQuantity?: number | null; // entrega con faltantes
  unitPrice: number;
  subtotal: number;
  product?: { name: string; unit?:string } | null;
};

type Order = {
  id: number;
  status: string;
  total: number;
  createdAt?: string | null;
  deliveryDate?: string | null;
  comments?: string | null;
  clientPaymentMethod?: string | null;
  editedAt?: string | null;
  editableUntil?: string | null;
  user?: { 
    name?: string;
    lastName?: string; 
    email?: string;
    phone?: string;
    dniCuil?: string;
    address?: string;
  } | null;
  items?: Item[];
};

export default function OrderDetailsModal({
  orderId,
  open,
  onClose,
  isAdmin,
}: {
  orderId: number | null;
  open: boolean;
  onClose: () => void;
  isAdmin: boolean;
}) {
  const confirmDialog = useConfirm();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading]=useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // PDF ya descargado para compartir por WhatsApp (en iPhone el menú de compartir tiene que
  // abrirse enseguida después del toque, sin esperar una descarga)
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);

  // cuenta regresiva de la ventana para modificar un pedido confirmado (solo cliente)
  const editSeconds = useCountdown(isAdmin ? null : order?.editableUntil);
  const canEditConfirmed = !isAdmin && order?.status === "confirmed" && editSeconds > 0;

  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  // acciones por item
  const [savingItemId, setSavingItemId] = useState<number | null>(null);
  const [removingItemId, setRemovingItemId] = useState<number | null>(null);

  const canEditDraft = useMemo(() => {
    return !isAdmin && order?.status === "draft";
  }, [isAdmin, order?.status]);

  const fetchOrder = async () => {
    if (!orderId) return;

    setLoading(true);
    const path = isAdmin
      ? `/api/orders/${orderId}`
      : `/api/orders/my/${orderId}`;

    try {
      const r = await apiFetch(path);
      const data = await r.json().catch(() => null);
      if (!r.ok) {
        setOrder(null);
        return;
      }
      setOrder(data);
      if (isAdmin) {
        setPdfBlob(null);
        apiFetch(`/api/orders/${orderId}/pdf`)
          .then((res) => (res.ok ? res.blob() : null))
          .then((blob) => setPdfBlob(blob))
          .catch(() => setPdfBlob(null));
      }
    } finally {
      setLoading(false);
    }
  };

  const shareWhatsapp = async () => {
    if (!order) return;
    const money = (n: number) =>
      new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(Number(n));
    const lines = [
      `Hola${order.user?.name ? ` ${order.user.name}` : ""}! Te paso el detalle de tu pedido #${order.id} en Morticia:`,
      "",
      ...(order.items ?? []).map(
        (i) => `• ${i.deliveredQuantity != null && i.deliveredQuantity !== i.quantity ? `${i.deliveredQuantity} de ${i.quantity}` : i.quantity} x ${i.product?.name ?? "Producto"}${i.product?.unit ? ` (${i.product.unit})` : ""} — ${money(i.subtotal)}`
      ),
      "",
      `*Total: ${money(order.total)}*`,
    ];
    if (order.deliveryDate) {
      lines.push(
        `Entrega: ${new Date(order.deliveryDate).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}`
      );
    }
    const result = await sharePdfOrWhatsapp({
      pdf: pdfBlob,
      filename: `pedido_${order.id}.pdf`,
      text: lines.join("\n"),
      phone: order.user?.phone,
    });
    if (result === "fallback" && !order.user?.phone) {
      toast.info("El cliente no tiene celular cargado: elegí el contacto en WhatsApp.");
    }
  };

  useEffect(() => {
    if (!open || !orderId) return;
    fetchOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderId, isAdmin]);

  const formatDate = (value?: string | null) => {
    if (!value) return "—";
    const d = new Date(value);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  const statusLabel: Record<string, string> = {
    draft: "Borrador",
    confirmed: "Confirmado",
    delivered: "Entregado",
    cancelled: "Cancelado",
  };

  const updateQty = async (itemId: number, qty: number) => {
    if (!orderId) return;
    
    const q = Number(qty);
    if (!q || q <= 0) {
      toast.error("Cantidad inválida");
      return;
    }

    setSavingItemId(itemId);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/items/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: q }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "No se pudo actualizar la cantidad");
        return;
      }

      await fetchOrder(); // refrescar total y subtotales
    } catch {
      toast.error("Error de red");
    } finally {
      setSavingItemId(null);
    }
  };

  const removeItem = async (itemId: number) => {
    if (!orderId) return;

    const ok = await confirmDialog({ title: "¿Quitar este producto del pedido?", confirmText: "Quitar", danger: true });
    if (!ok) return;

    setRemovingItemId(itemId);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/items/${itemId}`, {
        method: "DELETE",
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "No se pudo eliminar el producto");
        return;
      }

      await fetchOrder();
    } catch {
      toast.error("Error de red");
    } finally {
      setRemovingItemId(null);
    }
  };

  const viewPdf = async () => {
    if (!orderId) return;
    try{
      const path = isAdmin
      ? `/api/orders/${orderId}/pdf`
      : `/api/orders/my/${orderId}/pdf`;
      const res = await apiFetch(path);

      if (!res.ok){
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error || "No se pudo cargar el PDF");
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      window.open(url, "_blank");
    }catch{
      toast.error("Error cargando el PDF");
    }
  };

  const downloadPDF = async () => {
    if (!orderId) return;

    setDownloading(true);
    try{
      const path = isAdmin
      ? `/api/orders/${orderId}/pdf`
      : `/api/orders/my/${orderId}/pdf`;
      const res = await apiFetch(path);

      if (!res.ok){
        const data = await res.json().catch(() => ({}));
        toast.error(data?.error || "No se pudo descargar el PDF");
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pedido_${orderId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    }catch{
      toast.error("Error descargando el PDF");
    }finally{
      setDownloading(false);
    }
  };

  if(!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative w-full max-w-2xl max-h-[90vh] rounded-2xl bg-white shadow-2xl overflow-hidden border border-gray-200 flex flex-col">
        <div className="p-5 border-b flex items-center justify-between shrink-0 bg-white">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Detalle del pedido</h3>
            {order?.id && (
              <p className="text-sm text-gray-800">Pedido #{order.id}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && order && (
              <button
                onClick={shareWhatsapp}
                className="flex items-center gap-1.5 rounded-lg border border-green-300 bg-green-50 px-3 py-1 text-sm font-medium text-green-800 hover:bg-green-100"
                title="Mandar el pedido al cliente por WhatsApp"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </button>
            )}
            <button
              onClick={viewPdf}
              disabled={!orderId}
              className="rounded-lg border border-amber-300 text-amber-700 px-3 py-1 text-sm hover:bg-amber-50 disabled:opacity-60"
            >
              Ver PDF
            </button>
            <button
              onClick={onClose}
              className="rounded-lg border px-3 py-1 text-sm text-gray-700 hover:bg-gray-50"
            >
              Cerrar
            </button>
          </div>
        </div>

        <div className="p-5 text-gray-900 overflow-y-auto">
          {loading ? (
            <ListSkeleton className="py-2" />
          ) : !order ? (
            <div className="text-gray-600">No se pudo cargar.</div>
          ) : (
            <>
              {isAdmin && order.user && (
                <div className="mb-4 text-sm text-gray-800">
                  <div>
                    <b>Cliente:</b> {order.user.name}
                  </div>
                  {order.user.email && (
                    <div>
                      <b>Email:</b> {order.user.email}
                    </div>
                  )}
                </div>
              )}

              <div className="mb-4 flex items-center justify-between">
                <span className="inline-block text-xs bg-gray-100 text-gray-700 border border-gray-300 px-2 py-1 rounded-full">
                  {statusLabel[order.status]}
                </span>

                {canEditDraft && (
                  <span className="text-xs text-gray-600">
                    Podés editar porque está en <b>draft</b>
                  </span>
                )}

                {canEditConfirmed && (
                  <button
                    type="button"
                    onClick={() => setEditOpen(true)}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <Pencil className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />Modificar pedido · {formatCountdown(editSeconds)}
                  </button>
                )}
              </div>

              {(order.clientPaymentMethod || order.editedAt) && (
                <div className="mb-4 space-y-1 text-sm text-gray-800">
                  {order.clientPaymentMethod && (
                    <div>
                      <b>Forma de pago:</b>{" "}
                      {PAYMENT_LABELS[order.clientPaymentMethod] ?? order.clientPaymentMethod}
                    </div>
                  )}
                  {order.editedAt && (
                    <div className="text-xs text-amber-700">
                      Modificado por el cliente el{" "}
                      {new Date(order.editedAt).toLocaleString("es-AR", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="border rounded-xl overflow-hidden">
                <div className="grid grid-cols-12 bg-gray-100 p-3 text-xs font-semibold text-gray-700">
                  <div className="col-span-5">Producto</div>
                  <div className="col-span-3 text-right">Cant</div>
                  <div className="col-span-2 text-right">Precio</div>
                  <div className="col-span-2 text-right">Subtotal</div>
                </div>

                {order.items?.map((it) => (
                  <div
                    key={it.id}
                    className="grid grid-cols-12 p-3 border-t text-sm items-center gap-2 text-gray-900"
                  >
                    <div className="col-span-5 font-medium text-gray-900">
                      {it.product?.name ?? `Producto #${it.productId}`}
                    </div>

                    <div className="col-span-3 flex justify-end items-center gap-2">
                      {canEditDraft ? (
                        <>
                          <input
                            ref={(el) => { inputRefs.current[it.id] = el; }}
                            className="w-20 rounded-md border border-gray-300 bg-white px-2 py-1 text-right text-gray-900"
                            type="number"
                            min={1}
                            defaultValue={it.quantity}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                const v = Number(
                                  (e.target as HTMLInputElement).value
                                );
                                updateQty(it.id, v);
                              }
                            }}
                          />

                          <button
                            className="text-xs border border-gray-300 rounded-md px-2 py-1 text-gray-800 hover:bg-gray-50 disabled:opacity-60"
                            disabled={savingItemId === it.id}
                            onClick={() => {
                              const el = inputRefs.current[it.id];
                              const v = el ? Number(el.value) : it.quantity;
                              updateQty(it.id, v);
                            }}
                          >
                            {savingItemId === it.id ? "..." : "Guardar"}
                          </button>

                          <button
                            className="text-xs border border-red-200 text-red-700 rounded-md px-2 py-1 hover:bg-red-50 disabled:opacity-60"
                            disabled={removingItemId === it.id}
                            onClick={() => removeItem(it.id)}
                          >
                            {removingItemId === it.id ? "..." : "Quitar"}
                          </button>
                        </>
                      ) : (
                        <div className="text-right w-full text-gray-800">
                          {it.deliveredQuantity != null && it.deliveredQuantity !== it.quantity ? (
                            <span title="Entregado de lo pedido">
                              <b>{it.deliveredQuantity}</b> de {it.quantity}
                              <span className="block text-xs text-orange-700">faltante</span>
                            </span>
                          ) : (
                            it.quantity
                          )}
                        </div>
                      )}
                    </div>

                    <div className="col-span-2 text-right text-gray-800">
                      ${it.unitPrice}
                    </div>
                    <div className="col-span-2 text-right font-medium text-gray-900">
                      ${it.subtotal}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 text-right text-sm text-gray-900">
                <b>Total:</b> ${String(order.total)}
              </div>
            </>
          )}
        </div>
      </div>
      <EditConfirmedOrderModal
        order={order}
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={fetchOrder}
      />
    </div>
  );
}