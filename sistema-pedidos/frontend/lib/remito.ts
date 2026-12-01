import { apiFetch } from "@/lib/api";

// Descarga el remito de un pedido entregado (admin: cualquiera; sucursal: el suyo).
// Se descarga en vez de abrirse en otra pestaña porque, después de esperar al servidor,
// los navegadores suelen bloquear las ventanas nuevas.
export async function downloadOrderRemito(orderId: number | string, isAdmin: boolean) {
  const path = isAdmin ? `/api/orders/${orderId}/remito` : `/api/orders/my/${orderId}/remito`;
  const res = await apiFetch(path);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || "No se pudo generar el remito");
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `remito_${String(orderId).padStart(6, "0")}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}
