"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { toast } from "sonner";
import PaymentMethodPicker, { PaymentInfo } from "./PaymentMethodPicker";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { X } from "lucide-react";
import { PageSkeleton } from "@/components/ui/Skeleton";

type Product = {
  id: number;
  name: string;
  unit: string;
  price: number;
  stock: number;
  categoryId?: number | null;
  imageUrl?: string | null;
  category?:  {
    id: number;
    name: string;
  } | null;
};

type DraftItem = {
  id: number;
  productId: number;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  product?: Product;
};

type DraftOrder = {
  id: number;
  status: "draft";
  total: number;
  deliveryDate: string | null;
  comments: string | null;
  clientPaymentMethod?: string | null;
  items: DraftItem[];
};

function ProductThumbnail({ imageUrl, size = "h-12 w-12" }: { imageUrl?: string | null; size?: string }) {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt=""
        className={`${size} rounded-lg object-cover border border-gray-200 bg-gray-50 shrink-0`}
      />
    );
  }

  return (
    <div className={`${size} rounded-lg border border-gray-200 bg-gray-50 shrink-0 flex items-center justify-center text-gray-300`}>
      <svg xmlns="http://www.w3.org/2000/svg" className="h-1/2 w-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3 4.5h18M3.75 21h16.5a1.5 1.5 0 001.5-1.5V4.5a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 4.5v15a1.5 1.5 0 001.5 1.5z" />
      </svg>
    </div>
  );
}

export default function CreateOrderForm({ onSent }: { onSent?: () => void }) {
  const confirmDialog = useConfirm();
  const [draft, setDraft] = useState<DraftOrder | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const [comments, setComments] = useState("");
  const [deliveryDate, setDeliveryDate] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<string>("");
  const [paymentInfo, setPaymentInfo] = useState<PaymentInfo | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("");

  const [zoomedImage, setZoomedImage] = useState<string | null>(null);

  // Barra fija de resumen en mobile: permite saltar directo al pedido
  // sin tener que scrollear toda la lista de artículos.
  const cartPanelRef = useRef<HTMLDivElement | null>(null);
  const scrollToCart = () => {
    cartPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const filteredProducts = useMemo(() => {
    const s = q.trim().toLowerCase();
    return products.filter((p)  => {
      const matchesSearch = !s || p.name.toLowerCase().includes(s);
      const matchesCategory = 
        !categoryFilter || String(p.categoryId ?? "") === categoryFilter;
      
      return matchesSearch && matchesCategory;
    });
  }, [q, products, categoryFilter]);

  // Cantidad ya agregada al pedido por producto, para resaltar en el listado
  // qué productos están seleccionados y con qué cantidad.
  const cartQtyByProduct = useMemo(() => {
    const map = new Map<number, number>();
    for (const it of draft?.items ?? []) {
      map.set(it.productId, (map.get(it.productId) ?? 0) + it.quantity);
    }
    return map;
  }, [draft?.items]);

  const productsByCategory = useMemo(()   => {
    return filteredProducts.reduce((acc, product) => {
      const categoryName = product.category?.name || "Sin categoría";

      if (!acc[categoryName]){
        acc[categoryName] = [];
      }
      acc[categoryName].push(product);
      return acc;
    }, {} as Record<string, Product[]>);
  }, [filteredProducts]);

  // Aviso cuando un precio cambió desde que el producto se agregó al carrito
  const notifyPriceChanges = (changes: unknown, title: string) => {
    if (!Array.isArray(changes) || changes.length === 0) return;
    const money = (n: number) =>
      Number(n).toLocaleString("es-AR", { style: "currency", currency: "ARS" });
    const detail = (changes as { name: string; oldPrice: number; newPrice: number }[])
      .map((c) => `${c.name}: ${money(c.oldPrice)} → ${money(c.newPrice)}`)
      .join(" · ");
    toast.info(title, { description: detail, duration: 10000 });
  };

  const load = async (showLoader = false) => {
    if (showLoader) setLoading(true);
    try {
      const [draftRes, prodRes] = await Promise.all([
        apiFetch("/api/orders/my/draft"),
        apiFetch("/api/products"),
      ]);

      const draftData = await draftRes.json();
      const prodData = await prodRes.json();

      if (!draftRes.ok) throw new Error(draftData?.error || "No se pudo obtener draft");
      if (!prodRes.ok) throw new Error(prodData?.error || "No se pudo obtener productos");

      setDraft(draftData);
      notifyPriceChanges(draftData?.priceChanges, "Se actualizaron precios de tu carrito");
      setProducts(Array.isArray(prodData) ? prodData : []);
      setComments(draftData.comments ?? "");
      setDeliveryDate(draftData.deliveryDate ? String(draftData.deliveryDate).slice(0, 10) : "");
      setPaymentMethod(draftData.clientPaymentMethod ?? "");

      // alias / QR / minutos de edición (si falla, el selector usa opciones básicas)
      apiFetch("/api/orders/payment-info")
        .then((r) => (r.ok ? r.json() : null))
        .then((info) => info && setPaymentInfo(info))
        .catch(() => {});
    } catch (e: any) {
      toast.error(e?.message || "Error cargando datos");
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  useEffect(() => {
    load(true);
  }, []);

  const addProduct = async (productId: number) => {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/orders/${draft.id}/items`, {
        method: "POST",
        body: JSON.stringify({ productId, quantity: 1 }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data?.error || "Error agregando");

      await load();
    } finally {
      setBusy(false);
    }
  };

  const updateQty = async (itemId: number, quantity: number) => {
    if (!draft) return;
    setBusy(true);
    try {
      const res = await apiFetch(`/api/orders/${draft.id}/items/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data?.error || "Error actualizando");

      await load();
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (itemId: number) => {
    if (!draft) return;
    const ok = await confirmDialog({ title: "¿Quitar este producto del pedido?", confirmText: "Quitar", danger: true });
    if (!ok) return;

    setBusy(true);
    try {
      const res = await apiFetch(`/api/orders/${draft.id}/items/${itemId}`, {
        method: "DELETE",
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data?.error || "Error eliminando");

      await load();
    } finally {
      setBusy(false);
    }
  };

  const saveDraftMeta = async (options?: { silent?: boolean }) => {
    if (!draft) return false;
    if (!options?.silent) setBusy(true);
    try {
      const res = await apiFetch(`/api/orders/${draft.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          comments,
          deliveryDate: deliveryDate ? `${deliveryDate}T00:00:00` : null,
          clientPaymentMethod: paymentMethod || null,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "Error guardando datos del pedido");
        return false;
      }

      setDraft(data);
      return true;
    } finally {
      if (!options?.silent) setBusy(false);
    }
  };

  const sendOrder = async () => {
    if (!draft) return;
    if (!draft.items?.length) return toast.warning("El pedido está vacío.");
    if (!paymentMethod) return toast.warning("Elegí una forma de pago.");

    setBusy(true);
    try {
      const savedOk = await saveDraftMeta({ silent: true });
      if (!savedOk) return; // 👈 no sigas si falló el guardado de fecha/comentarios

      const res = await apiFetch(`/api/orders/${draft.id}/send`, {
        method: "PATCH",
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data?.error || "Error enviando pedido");
        return;
      }

      const minutes = paymentInfo?.editWindowMinutes ?? 120;
      const hours = Math.floor(minutes / 60);
      const remainingMinutes = minutes % 60;

      const windowText = [
        hours > 0 ? `${hours} ${hours === 1 ? "hora" : "horas"}` : "",
        remainingMinutes > 0 ? `${remainingMinutes} min` : "",
      ]
        .filter(Boolean)
        .join(" ");
      toast.success(`Pedido enviado. Podés modificarlo durante las próximas ${windowText} desde tu historial.`);
      notifyPriceChanges(data?.priceChanges, "El pedido se confirmó con los precios actualizados");
      setComments("");
      setDeliveryDate("");
      setPaymentMethod("");
      await load();
    } catch (error) {
      console.error(error);
      toast.error("Error enviando pedido");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton />;
  if (!draft) return <div className="text-gray-600">No se pudo cargar el pedido.</div>;

  return (
    <>
    <div className="grid grid-cols-1 gap-5 pb-24 lg:grid-cols-12 lg:pb-0">
      {/* LEFT */}
      <div className="min-w-0 lg:col-span-4 rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b bg-gray-900">
          <h3 className="font-semibold text-white text-lg">Artículos</h3>
          <p className="text-sm text-gray-300">Elegí los artículos a pedir</p>
        </div>
        <select
          className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-300"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          disabled={busy}
        >
          <option value="">Todas las categorías</option>
          {Object.entries(productsByCategory).map(([categoryName, items]) => {
            const first = items[0];
            return first?.categoryId ? (
              <option key={categoryName} value={String(first.categoryId)}>
                {categoryName}
              </option>
            ) : null;
          })}
        </select>
        <div className="p-4 space-y-3">
          <input
            className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
            placeholder="Buscar producto..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            disabled={busy}
          />

          <div className="mt-4 max-h-[460px] overflow-auto rounded-xl border border-gray-200 bg-white">
            {filteredProducts.length === 0 ? (
              <div className="p-4 text-sm text-gray-500">Sin resultados</div>
            ) : (
              <div className="p-3 space-y-4">
                {Object.entries(productsByCategory).map(([categoryName, items]) => (
                  <div key={categoryName}>
                    <div className="mb-2 rounded-lg bg-amber-100 px-3 py-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-amber-800">
                        {categoryName}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {items.map((p) => {
                        const inCartQty = cartQtyByProduct.get(p.id) ?? 0;
                        const selected = inCartQty > 0;

                        return (
                          <div
                            key={p.id}
                            className={`w-full rounded-xl border px-4 py-3 transition ${
                              selected
                                ? "border-amber-400 bg-amber-50 ring-1 ring-amber-300"
                                : "border-gray-200 bg-white hover:bg-amber-50"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (p.imageUrl) setZoomedImage(p.imageUrl);
                                }}
                                className="relative shrink-0 cursor-zoom-in"
                                title="Ver foto más grande"
                              >
                                <ProductThumbnail imageUrl={p.imageUrl} size="h-20 w-20" />
                                {selected && (
                                  <span className="absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-500 px-1.5 text-xs font-bold text-white shadow-sm">
                                    {inCartQty}
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => addProduct(p.id)}
                                disabled={busy || p.stock === 0}
                                className="min-w-0 flex-1 text-left disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="block text-sm font-semibold text-gray-900 break-words">
                                        {p.name}
                                      </span>
                                      {selected && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-white">
                                          En el pedido · x{inCartQty}
                                        </span>
                                      )}
                                    </div>

                                    <span className="mt-1 block text-xs text-gray-500">
                                      Unidad: {p.unit}
                                    </span>

                                    <span
                                      className={`mt-1 block text-xs font-medium ${
                                        p.stock > 5
                                          ? "text-green-600"
                                          : p.stock > 0
                                          ? "text-amber-600"
                                          : "text-red-600"
                                      }`}
                                    >
                                      Stock disponible: {p.stock}
                                    </span>
                                  </div>

                                  <span className="whitespace-nowrap text-sm font-semibold text-gray-800">
                                    ${p.price.toLocaleString()}
                                  </span>
                                </div>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT */}
      <div ref={cartPanelRef} className="min-w-0 lg:col-span-8 rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b bg-gray-900 flex items-start justify-between gap-4">
          <div>
            <h3 className="font-semibold text-white text-lg">Pedido</h3>
            <p className="text-sm text-gray-300">Indicá la cantidad a pedir</p>
          </div>

          <span className="inline-flex rounded-full bg-amber-100 text-amber-800 px-3 py-1 text-xs font-medium">
            Draft #{draft.id}
          </span>
        </div>

        <div className="p-4">
          {/* Fecha */}
          <div className="mb-4">
            <label className="text-sm font-medium text-gray-900">
              Fecha de entrega
            </label>
            <input
              type="date"
              className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-300"
              min={today}
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
              disabled={busy}
            />
          </div>

          {/* Productos del pedido */}
          <div className="rounded-xl border border-gray-200 overflow-hidden">
            {!draft.items?.length ? (
              <div className="p-4 text-sm text-gray-500">
                Todavía no agregaste productos.
              </div>
            ) : (
              <>
                {/* Mobile: tarjetas apiladas, sin scroll horizontal */}
                <div className="divide-y md:hidden">
                  {draft.items.map((it) => (
                    <div key={it.id} className="p-3 space-y-2 text-sm text-gray-900">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium break-words">
                            {it.product?.name ?? `Producto #${it.productId}`}
                          </div>
                          {it.product?.unit && (
                            <div className="text-xs text-gray-500 mt-0.5">
                              Unidad: {it.product.unit}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(it.id)}
                          disabled={busy}
                          className="shrink-0 rounded-lg border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          Quitar
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <label className="text-xs text-gray-500">Cant.</label>
                          <input
                            key={`${it.id}-${it.quantity}`}
                            type="number"
                            min={1}
                            className="w-16 rounded-lg border border-gray-300 px-2 py-1 text-right text-gray-900"
                            defaultValue={it.quantity}
                            disabled={busy}
                            onBlur={(e) => {
                              const nextQty = Number(e.target.value);
                              if (!Number.isFinite(nextQty) || nextQty < 1) {
                                e.target.value = String(it.quantity);
                                return;
                              }
                              updateQty(it.id, nextQty);
                            }}
                          />
                        </div>

                        <div className="text-right">
                          <div className="text-xs text-gray-500">
                            ${Number(it.unitPrice).toLocaleString()} c/u
                          </div>
                          <div className="font-semibold">
                            ${Number(it.subtotal).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop: tabla */}
                <div className="hidden md:block">
                  <div className="grid grid-cols-12 bg-amber-50 px-3 py-3 text-xs font-semibold text-gray-700 border-b">
                    <div className="col-span-5">Nombre</div>
                    <div className="col-span-2 text-right">Cantidad</div>
                    <div className="col-span-2 text-right">$ c/u</div>
                    <div className="col-span-2 text-right">Sub-total</div>
                    <div className="col-span-1 text-right">X</div>
                  </div>

                  {draft.items.map((it) => (
                    <div
                      key={it.id}
                      className="grid grid-cols-12 px-3 py-3 border-b text-sm items-center text-gray-900"
                    >
                      <div className="col-span-5">
                        <div className="font-medium">
                          {it.product?.name ?? `Producto #${it.productId}`}
                        </div>
                        {it.product?.unit && (
                          <div className="text-xs text-gray-500 mt-1">
                            Unidad: {it.product.unit}
                          </div>
                        )}
                      </div>

                      <div className="col-span-2 flex justify-end">
                        <input
                          key={`${it.id}-${it.quantity}`}
                          type="number"
                          min={1}
                          className="w-20 rounded-lg border border-gray-300 px-2 py-1 text-right text-gray-900"
                          defaultValue={it.quantity}
                          disabled={busy}
                          onBlur={(e) => {
                            const nextQty = Number(e.target.value);
                            if (!Number.isFinite(nextQty) || nextQty < 1) {
                              e.target.value = String(it.quantity);
                              return;
                            }
                            updateQty(it.id, nextQty);
                          }}
                        />
                      </div>

                      <div className="col-span-2 text-right font-medium text-gray-800">
                        ${Number(it.unitPrice).toLocaleString()}
                      </div>

                      <div className="col-span-2 text-right font-semibold text-gray-900">
                        ${Number(it.subtotal).toLocaleString()}
                      </div>

                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeItem(it.id)}
                          disabled={busy}
                          className="rounded-lg border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50"
                        >
                          x
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Comentarios */}
          <div className="mt-4">
            <label className="text-sm font-medium text-gray-900">
              Comentarios
            </label>
            <textarea
              className="mt-1 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
              rows={3}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              disabled={busy}
              placeholder="Ej: entregar por la mañana..."
            />
          </div>

          {/* Forma de pago */}
          <div className="mt-4">
            <PaymentMethodPicker
              value={paymentMethod}
              onChange={setPaymentMethod}
              info={paymentInfo}
              disabled={busy}
            />
          </div>

          {/* Total + enviar */}
          <div className="mt-5 flex flex-col items-stretch gap-4 sm:items-center sm:justify-between">
            <div className="text-sm text-gray-900">
              Total:{" "}
              <b className="text-lg text-gray-900">
                ${Number(draft.total ?? 0).toLocaleString()}
              </b>
            </div>

            <button
              type="button"
              onClick={sendOrder}
              disabled={busy || !draft.items?.length}
              className="w-full rounded-xl bg-amber-500 hover:bg-amber-600 text-gray-950 font-semibold px-5 py-3 transition disabled:opacity-50"
            >
              {busy ? "Procesando..." : "Enviar pedido"}
            </button>
          </div>
        </div>
      </div>
    </div>

    {/* Barra fija de resumen — solo mobile */}
    {draft.items?.length ? (
      <div className="fixed inset-x-0 bottom-16 md:bottom-0 z-40 border-t border-amber-200 bg-white/95 backdrop-blur px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] lg:hidden">
        <button
          type="button"
          onClick={scrollToCart}
          className="flex w-full items-center justify-between gap-3 rounded-xl bg-amber-500 px-4 py-3 text-gray-950 shadow-sm active:scale-[0.98]"
        >
          <span className="text-sm font-semibold">
            {draft.items.length} {draft.items.length === 1 ? "producto" : "productos"}
          </span>
          <span className="text-sm font-bold">
            ${Number(draft.total ?? 0).toLocaleString()} · Ver pedido
          </span>
        </button>
      </div>
    ) : null}

    {zoomedImage && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        onClick={() => setZoomedImage(null)}
      >
        <img
          src={zoomedImage}
          alt=""
          className="max-h-[85vh] max-w-[90vw] rounded-2xl object-contain shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        />

        <button
          type="button"
          onClick={() => setZoomedImage(null)}
          className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-2 text-sm font-semibold text-gray-900 hover:bg-white"
        >
          Cerrar <X className="inline-block h-4 w-4 align-[-3px]" />
        </button>
      </div>
    )}
  </>
  );
}