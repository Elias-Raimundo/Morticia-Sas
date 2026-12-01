import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { customerEmail, customerTaxId } from "./customer.js";
import { effectiveQuantity } from "./delivery.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TZ = "America/Argentina/Buenos_Aires";

export const remitoNumber = (id) => String(id).padStart(6, "0");

// Sin decimales si el importe es entero; con siempre 2 decimales si no ($ 1.250,50).
const money = (value) => {
  const n = Number(value) || 0;
  const hasDecimals = Math.abs(n - Math.round(n)) > 0.0001;
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(n);
};

const formatDateTime = (value) => {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-AR", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// Remito de lo que salió del depósito: ventas al público y pedidos de sucursales ya
// entregados. Muestra lo ENTREGADO (si hubo faltantes, lo aclara). No es una factura:
// lo aclara al pie.
export function buildRemitoPdf(order) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 40 });
      const chunks = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));

      const margin = doc.page.margins.left;
      const pageHeight = doc.page.height;
      const contentWidth = doc.page.width - margin * 2;
      const bottomLimit = pageHeight - margin - 10;

      const user = order?.user ?? {};
      const allItems = Array.isArray(order?.items) ? order.items : [];
      // en el remito va lo que salió; lo que no se entregó nada se informa como faltante
      const items = allItems.filter((it) => effectiveQuantity(it) > 0);
      const shortages = allItems.filter(
        (it) => it.deliveredQuantity != null && it.deliveredQuantity < it.quantity
      );
      const isBranchOrder = !order?.isCounterSale;
      const logoPath = path.join(__dirname, "../assets/logo2sin.png");

      // ===== Encabezado =====
      const logoSize = 85;
      if (fs.existsSync(logoPath)) {
        doc.image(logoPath, margin, margin, { width: logoSize, height: logoSize });
      }
      const textX = margin + logoSize + 15;
      const textW = contentWidth - (logoSize + 15);

      doc.font("Helvetica-Bold").fontSize(24).fillColor("#111").text("REMITO", textX, margin + 2, { width: textW });
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#111").text(`N° ${remitoNumber(order?.id ?? 0)}`, textX, margin + 32, { width: textW });
      doc.font("Helvetica").fontSize(10).fillColor("#333")
        .text(isBranchOrder ? `Morticia-SAS · Pedido #${order?.id}` : "Morticia-SAS", textX, margin + 50, { width: textW })
        .text(`Fecha: ${formatDateTime(order?.deliveredAt ?? order?.createdAt)}`, textX, margin + 63, { width: textW });

      const headerBottom = margin + logoSize + 12;
      doc.moveTo(margin, headerBottom).lineTo(margin + contentWidth, headerBottom).strokeColor("#d1d5db").stroke();

      // ===== Cliente =====
      let y = headerBottom + 14;
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#111").text("Cliente", margin, y);
      y += 20;

      const rows = [
        ["Local", user.name],
        ["Razón social", user.legalName],
        ["CUIT/CUIL", customerTaxId(user.dniCuil)],
        ["Dirección", user.address],
        ["Email", customerEmail(user)],
        ["Teléfono", user.phone],
      ].filter(([, v]) => v && String(v).trim());

      for (const [label, value] of rows) {
        doc.font("Helvetica-Bold").fontSize(10).fillColor("#374151").text(`${label}: `, margin, y, { continued: true, width: contentWidth });
        doc.font("Helvetica").fillColor("#111").text(String(value));
        y = doc.y + 3;
      }

      y += 8;
      doc.moveTo(margin, y).lineTo(margin + contentWidth, y).strokeColor("#d1d5db").stroke();
      y += 14;

      // ===== Tabla =====
      const colProducto = margin;
      const colCant = margin + 290;
      const colPrecio = margin + 350;
      const colSub = margin + 430;

      const drawTableHeader = () => {
        doc.rect(margin, y - 4, contentWidth, 18).fill("#f3f4f6");
        doc.font("Helvetica-Bold").fillColor("#374151").fontSize(9);
        doc.text("Producto", colProducto + 6, y);
        doc.text("Cant.", colCant, y, { width: 50, align: "right" });
        doc.text("Precio unit.", colPrecio, y, { width: 70, align: "right" });
        doc.text("Subtotal", colSub, y, { width: 85, align: "right" });
        y += 22;
      };
      drawTableHeader();

      doc.font("Helvetica").fontSize(10).fillColor("#111");
      let subtotal = 0;
      for (const it of items) {
        if (y > bottomLimit - 30) {
          doc.addPage();
          y = margin;
          drawTableHeader();
          doc.font("Helvetica").fontSize(10).fillColor("#111");
        }
        const name = it?.product?.name ?? `Producto #${it?.productId ?? "—"}`;
        const unit = it?.product?.unit ? ` (${it.product.unit})` : "";
        const sub = Number(it?.subtotal) || 0;
        subtotal += sub;

        const qty = effectiveQuantity(it);
        const label = qty !== it.quantity ? `${name}${unit} (pedido: ${it.quantity})` : `${name}${unit}`;
        const h = doc.heightOfString(label, { width: 275 });
        doc.text(label, colProducto + 6, y, { width: 275 });
        doc.text(String(qty), colCant, y, { width: 50, align: "right" });
        doc.text(money(it?.unitPrice), colPrecio, y, { width: 70, align: "right" });
        doc.text(money(sub), colSub, y, { width: 85, align: "right" });
        y += Math.max(h, 12) + 5;
        doc.moveTo(margin, y - 2).lineTo(margin + contentWidth, y - 2).strokeColor("#f1f5f9").stroke();
      }

      // ===== Totales =====
      const total = Number(order?.total) || 0;
      const discount = subtotal - total;
      const boxW = 220;
      const boxX = margin + contentWidth - boxW;

      if (y + 120 > bottomLimit) {
        doc.addPage();
        y = margin;
      }
      y += 10;

      doc.font("Helvetica").fontSize(10).fillColor("#374151");
      if (discount > 0.005) {
        doc.text("Subtotal", boxX, y, { width: boxW - 10, continued: false });
        doc.text(money(subtotal), boxX, y, { width: boxW - 10, align: "right" });
        y += 15;
        doc.text("Descuento", boxX, y, { width: boxW - 10 });
        doc.text(`- ${money(discount)}`, boxX, y, { width: boxW - 10, align: "right" });
        y += 18;
      }
      doc.rect(boxX, y, boxW, 32).fillAndStroke("#f9fafb", "#e5e7eb");
      doc.font("Helvetica-Bold").fillColor("#111").fontSize(11).text("TOTAL", boxX + 10, y + 10);
      doc.fontSize(14).text(money(total), boxX, y + 8, { width: boxW - 10, align: "right" });
      y += 44;

      // Estado de cobro
      const paid = !!order?.paymentMethod;
      doc.font("Helvetica-Bold").fontSize(10).fillColor(paid ? "#166534" : "#92400e").text(
        paid
          ? `Cobrado en el momento — ${capitalize(order.paymentMethod)}`
          : isBranchOrder
            ? "Se carga a la cuenta corriente del cliente"
            : "A cuenta — pendiente de cobro",
        margin, y, { width: contentWidth }
      );
      y = doc.y + 6;

      if (shortages.length > 0) {
        const detail = shortages
          .map((it) => `${it?.product?.name ?? `#${it.productId}`}: faltaron ${it.quantity - it.deliveredQuantity}`)
          .join(" · ");
        doc.font("Helvetica-Bold").fontSize(10).fillColor("#9a3412").text(`Faltantes: ${detail}`, margin, y, { width: contentWidth });
        y = doc.y + 6;
      }

      if (order?.comments) {
        doc.font("Helvetica").fontSize(10).fillColor("#333").text(`Observaciones: ${order.comments}`, margin, y, { width: contentWidth });
        y = doc.y + 6;
      }

      // ===== Firma y aclaración =====
      if (y + 90 > bottomLimit) {
        doc.addPage();
        y = margin;
      }
      y += 34;
      const lineW = 190;
      doc.strokeColor("#9ca3af");
      doc.moveTo(margin, y).lineTo(margin + lineW, y).stroke();
      doc.moveTo(margin + contentWidth - lineW, y).lineTo(margin + contentWidth, y).stroke();
      doc.font("Helvetica").fontSize(9).fillColor("#6b7280");
      doc.text("Recibí conforme (firma)", margin, y + 4, { width: lineW, align: "center" });
      doc.text("Aclaración", margin + contentWidth - lineW, y + 4, { width: lineW, align: "center" });
      y += 30;
      doc.fontSize(8).fillColor("#9ca3af").text("Documento no válido como factura", margin, y, { width: contentWidth, align: "center" });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
