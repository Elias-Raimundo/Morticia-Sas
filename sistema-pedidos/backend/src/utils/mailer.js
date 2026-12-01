import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

export async function sendOrderEmail({
  to,
  subject,
  html,
  replyTo,
  pdfBuffer,
  filename,
}) {
  // MAIL_DISABLED=1 (pruebas): no se manda nada
  if (process.env.MAIL_DISABLED === "1") return null;

  const toList = Array.isArray(to)
    ? to
    : String(to)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

  const { data, error } = await resend.emails.send({
    from: "Morticia <pedidos@morticia-sas.com>",
    to: toList,
    subject,
    html,
    replyTo: replyTo || undefined,
    // el adjunto es opcional (el mail de "cuenta aprobada" no lleva PDF)
    attachments: pdfBuffer ? [{ filename, content: pdfBuffer }] : undefined,
  });

  if (error) {
    throw new Error(error.message || "Error enviando email con Resend");
  }

  return data;
}