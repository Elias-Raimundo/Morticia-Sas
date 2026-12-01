-- Registro con aprobación: las cuentas que se registran solas quedan pendientes hasta que
-- un admin las aprueba. Las cuentas que ya existían quedan aprobadas (default false).
ALTER TABLE "User" ADD COLUMN "pendingApproval" BOOLEAN NOT NULL DEFAULT false;

-- Notificaciones con link (por ejemplo, la de "cuenta nueva pendiente" lleva a Administración)
ALTER TABLE "Notification" ADD COLUMN "link" TEXT;
