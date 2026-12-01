// Para meter texto que escribió un usuario (nombre, email, comentarios, nombres de
// productos) dentro del HTML de un mail. Sin esto, un "nombre" como
// <a href="https://sitio-falso">Ver pedido</a> se mostraría como un link real en el
// mail que reciben los admins.
const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export const escapeHtml = (value) =>
  value === null || value === undefined ? "" : String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);

// Para el asunto del mail: una sola línea, sin saltos ni caracteres de control.
export const oneLine = (value, max = 120) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
