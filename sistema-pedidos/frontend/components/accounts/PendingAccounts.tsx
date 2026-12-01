"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { useConfirm } from "@/components/ui/ConfirmDialog";

type PendingAccount = {
  id: number;
  name: string;
  lastName: string;
  email: string;
  dniCuil: string;
  phone: string;
  address: string;
  createdAt: string;
};

const fmtDate = (d: string) =>
  new Date(d).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "America/Argentina/Buenos_Aires",
  });

// Cuentas que se registraron solas y esperan que un admin las apruebe. Hasta entonces
// no pueden entrar ni hacer pedidos. Si no hay ninguna, no se muestra nada.
export default function PendingAccounts({ onApproved }: { onApproved?: () => void }) {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<PendingAccount[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    try {
      const res = await apiFetch("/api/accounts/pending");
      const data = await res.json().catch(() => []);
      setItems(res.ok && Array.isArray(data) ? data : []);
    } catch {
      setItems([]);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const approve = async (a: PendingAccount) => {
    setBusyId(a.id);
    try {
      const res = await apiFetch(`/api/accounts/${a.id}/approve`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data?.error || "No se pudo aprobar la cuenta");
      toast.success(`Cuenta de ${a.name} aprobada. Le avisamos por mail.`);
      setItems((prev) => prev.filter((x) => x.id !== a.id));
      onApproved?.();
    } catch {
      toast.error("Error de red");
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (a: PendingAccount) => {
    const ok = await confirmDialog({
      title: `¿Rechazar la cuenta de "${a.name} ${a.lastName}"?`,
      message: "Se borra la cuenta. Si es un error, la persona puede volver a registrarse.",
      confirmText: "Rechazar",
      danger: true,
    });
    if (!ok) return;

    setBusyId(a.id);
    try {
      const res = await apiFetch(`/api/accounts/${a.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data?.error || "No se pudo rechazar la cuenta");
      toast.success("Cuenta rechazada");
      setItems((prev) => prev.filter((x) => x.id !== a.id));
    } catch {
      toast.error("Error de red");
    } finally {
      setBusyId(null);
    }
  };

  if (items.length === 0) return null;

  return (
    <div id="pendientes" className="scroll-mt-6 overflow-hidden rounded-2xl border border-orange-300 bg-white shadow-sm">
      <div className="border-b bg-orange-50 px-5 py-4">
        <h2 className="text-lg font-bold text-gray-900">
          Cuentas para aprobar <span className="ml-1 rounded-full bg-orange-500 px-2 py-0.5 text-sm text-white">{items.length}</span>
        </h2>
        <p className="text-sm text-gray-600">
          Se registraron desde la página. Hasta que las apruebes no pueden entrar ni hacer pedidos.
        </p>
      </div>
      <ul className="divide-y">
        {items.map((a) => (
          <li key={a.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0 text-sm">
              <div className="font-semibold text-gray-900">
                {a.name} {a.lastName}
              </div>
              <div className="text-gray-700">{a.email}</div>
              <div className="text-xs text-gray-500">
                CUIT/DNI {a.dniCuil} · Tel. {a.phone} · {a.address}
              </div>
              <div className="text-xs text-gray-400">Se registró el {fmtDate(a.createdAt)}</div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => reject(a)}
                disabled={busyId === a.id}
                className="rounded-xl border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                Rechazar
              </button>
              <button
                type="button"
                onClick={() => approve(a)}
                disabled={busyId === a.id}
                className="rounded-xl bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                {busyId === a.id ? "..." : "Aprobar"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
