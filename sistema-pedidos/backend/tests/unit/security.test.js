import { test } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { escapeHtml, oneLine } from "../../src/utils/html.js";

process.env.JWT_SECRET ||= "secreto-de-pruebas-123";
const { generateToken, shouldRefresh, sessionSeconds } = await import("../../src/utils/generateToken.js");

test("escapeHtml neutraliza HTML metido en un nombre", () => {
  assert.equal(
    escapeHtml('<a href="https://falso.com">Ver pedido</a>'),
    "&lt;a href=&quot;https://falso.com&quot;&gt;Ver pedido&lt;/a&gt;"
  );
  assert.equal(escapeHtml("Bar O'Higgins & Cía"), "Bar O&#39;Higgins &amp; Cía");
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml("Casa Vieja"), "Casa Vieja");
});

test("oneLine deja el asunto del mail en una sola línea", () => {
  assert.equal(oneLine("Bull\r\nBcc: alguien@x.com"), "Bull Bcc: alguien@x.com");
  assert.equal(oneLine("  Casa   Madre  "), "Casa Madre");
  assert.equal(oneLine("x".repeat(500)).length, 120);
});

test("la sesión dura 24 h por defecto y se puede configurar", () => {
  delete process.env.SESSION_HOURS;
  assert.equal(sessionSeconds(), 24 * 3600);
  process.env.SESSION_HOURS = "12";
  assert.equal(sessionSeconds(), 12 * 3600);
  process.env.SESSION_HOURS = "cualquier cosa";
  assert.equal(sessionSeconds(), 24 * 3600);
  delete process.env.SESSION_HOURS;

  const token = generateToken({ id: 1, role: "client" });
  const { iat, exp } = jwt.decode(token);
  assert.equal(exp - iat, 24 * 3600);
});

test("se renueva el token recién después de 30 minutos de emitido", () => {
  const now = Date.now();
  const iat = Math.floor(now / 1000);
  assert.equal(shouldRefresh({ iat }, now), false);
  assert.equal(shouldRefresh({ iat: iat - 29 * 60 }, now), false);
  assert.equal(shouldRefresh({ iat: iat - 31 * 60 }, now), true);
  assert.equal(shouldRefresh({}, now), false);
});
