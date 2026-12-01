import prisma from "../prisma.js";
import { AppError } from "../utils/AppError.js";
import { invalidateUserStatus } from "../middleware/auth.middleware.js";
import { hashPassword } from "../utils/hash.js";
import { sendOrderEmail } from "../utils/mailer.js";
import { escapeHtml } from "../utils/html.js";

// Elimina una cuenta:
//  - Si no tiene pedidos ni movimientos de saldo, se borra de verdad.
//  - Si ya tiene historial, se ARCHIVA: deja de aparecer y de poder entrar, pero
//    se conservan sus pedidos y saldos (borrarla los rompería). Además se le
//    "libera" el email y el DNI/CUIL para que esa persona pueda volver a registrarse.
export const deleteAccount = async (id, actorId) => {
  const userId = Number(id);
  if (Number.isNaN(userId)) throw new AppError("ID inválido", 400);
  if (userId === Number(actorId)) throw new AppError("No podés eliminar tu propia cuenta", 400);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.active) throw new AppError("Cuenta no encontrada", 404);

  if (user.role === "admin") {
    const otherAdmins = await prisma.user.count({
      where: { role: "admin", active: true, NOT: { id: userId } },
    });
    if (otherAdmins === 0) {
      throw new AppError("No se puede eliminar la última cuenta de administrador", 400);
    }
  }

  const [orders, movements] = await Promise.all([
    prisma.order.count({ where: { userId } }),
    prisma.balanceMovement.count({ where: { userId } }),
  ]);

  if (orders === 0 && movements === 0) {
    await prisma.$transaction(async (tx) => {
      await tx.notification.deleteMany({ where: { userId } });
      await tx.user.delete({ where: { id: userId } }); // sus bienes quedan sin cliente (SetNull)
    });
    invalidateUserStatus(userId);
    return { result: "deleted", message: "Cuenta eliminada" };
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      active: false,
      receiveOrderEmails: false,
      email: `archivada-${userId}-${user.email}`,
      dniCuil: `archivada-${userId}-${user.dniCuil}`,
    },
  });
  invalidateUserStatus(userId);
  return {
    result: "archived",
    message: "La cuenta tenía historial: se archivó (ya no puede entrar) y se conservaron sus pedidos y saldos",
  };
};

// El admin le asigna una contraseña nueva a una cuenta (cliente con acceso o admin).
// Reemplaza al viejo "recuperar contraseña" público, que dejaba cambiar la clave de
// cualquiera sabiendo solo el email.
export const setPassword = async (id, password) => {
  const userId = Number(id);
  if (Number.isNaN(userId)) throw new AppError("ID inválido", 400);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, active: true, hasAccess: true },
  });
  if (!user || !user.active) throw new AppError("Cuenta no encontrada", 404);
  if (user.hasAccess === false) {
    throw new AppError("Esta cuenta no tiene acceso al sistema, no usa contraseña", 400);
  }

  await prisma.user.update({
    where: { id: userId },
    data: { password: await hashPassword(password), passwordChangedAt: new Date() },
  });
  invalidateUserStatus(userId); // sus sesiones abiertas se cierran

  return { message: "Contraseña actualizada" };
};

// ---------- Cuentas que se registraron solas y esperan aprobación ----------

export const listPendingAccounts = () =>
  prisma.user.findMany({
    where: { role: "client", active: true, pendingApproval: true },
    select: {
      id: true, name: true, lastName: true, email: true, dniCuil: true,
      phone: true, address: true, createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

// Aprueba la cuenta: desde ahí puede entrar y hacer pedidos. Se le avisa por mail
// (si el mail falla, la cuenta queda aprobada igual) y con una notificación.
export const approveAccount = async (id) => {
  const userId = Number(id);
  if (Number.isNaN(userId)) throw new AppError("ID inválido", 400);

  const updated = await prisma.$transaction(async (tx) => {
    const marked = await tx.user.updateMany({
      where: { id: userId, active: true, pendingApproval: true },
      data: { pendingApproval: false },
    });
    if (marked.count === 0) throw new AppError("No hay una cuenta pendiente con ese ID", 404);

    await tx.notification.create({
      data: { userId, message: "¡Tu cuenta fue aprobada! Ya podés hacer pedidos." },
    });
    return tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } });
  });
  invalidateUserStatus(userId);

  sendOrderEmail({
    to: updated.email,
    subject: "Tu cuenta en Morticia fue aprobada",
    html: `
      <div style="font-family: Arial, sans-serif;">
        <h2>¡Hola ${escapeHtml(updated.name)}!</h2>
        <p>Tu cuenta ya está habilitada. Podés entrar con tu email y la contraseña que elegiste al registrarte.</p>
      </div>`,
  }).catch((e) => console.error(`No se pudo mandar el mail de aprobación a la cuenta #${userId}:`, e?.message ?? e));

  return { message: "Cuenta aprobada", user: updated };
};
