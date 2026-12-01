import express from "express";
import { authMiddleware, requireRole } from "../middleware/auth.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import * as accountController from "../controllers/account.controller.js";
import { accountIdParamSchema, setPasswordSchema } from "../validators/account.validator.js";

const router = express.Router();

router.use(authMiddleware, requireRole("admin"));

// Cuentas que se registraron solas y esperan aprobación
router.get("/pending", accountController.listPendingAccounts);
router.post("/:id/approve", validate(accountIdParamSchema, "params"), accountController.approveAccount);
// (rechazar una cuenta pendiente = eliminarla, con el DELETE de abajo)

// Eliminar (o archivar, si tiene historial) una cuenta de cliente o de administrador
router.delete("/:id", validate(accountIdParamSchema, "params"), accountController.deleteAccount);

// Asignar una contraseña nueva a una cuenta: { "password": "..." }
router.patch(
  "/:id/password",
  validate(accountIdParamSchema, "params"),
  validate(setPasswordSchema),
  accountController.setPassword
);

export default router;
