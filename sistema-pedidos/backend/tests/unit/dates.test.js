import { test } from "node:test";
import assert from "node:assert/strict";
import { todayYmdArgentina, deliveryYmd, isDeliveryAfterToday, parseDeliveryDate } from "../../src/utils/dates.js";

// 1 de diciembre, 22:30 en Argentina = 2 de diciembre 01:30 UTC.
// Es el caso que fallaba: en el servidor (UTC) ya era "mañana".
const NIGHT_AR = new Date("2026-12-02T01:30:00Z");
// 1 de diciembre, 10:00 en Argentina
const MORNING_AR = new Date("2026-12-01T13:00:00Z");

test("todayYmdArgentina usa el calendario argentino, no el del servidor", () => {
  assert.equal(todayYmdArgentina(NIGHT_AR), "2026-12-01");
  assert.equal(todayYmdArgentina(MORNING_AR), "2026-12-01");
});

test("deliveryYmd lee la fecha como la manda el frontend y como queda guardada", () => {
  assert.equal(deliveryYmd("2026-12-02T00:00:00"), "2026-12-02");
  assert.equal(deliveryYmd("2026-12-02"), "2026-12-02");
  assert.equal(deliveryYmd(new Date("2026-12-02T00:00:00Z")), "2026-12-02");
  assert.equal(deliveryYmd(null), null);
  assert.equal(deliveryYmd(""), null);
  assert.equal(deliveryYmd("cualquier cosa"), null);
});

test("de noche en Argentina, mañana sigue siendo una fecha válida", () => {
  assert.equal(isDeliveryAfterToday("2026-12-02T00:00:00", NIGHT_AR), true);
  assert.equal(isDeliveryAfterToday(new Date("2026-12-02T00:00:00Z"), NIGHT_AR), true);
});

test("hoy y días anteriores se rechazan a cualquier hora", () => {
  for (const now of [NIGHT_AR, MORNING_AR]) {
    assert.equal(isDeliveryAfterToday("2026-12-01T00:00:00", now), false);
    assert.equal(isDeliveryAfterToday("2026-11-30T00:00:00", now), false);
  }
});

test("sin fecha no es válida", () => {
  assert.equal(isDeliveryAfterToday(null, MORNING_AR), false);
});

test("parseDeliveryDate guarda el día elegido a medianoche UTC, sin depender del servidor", () => {
  assert.equal(parseDeliveryDate("2026-12-02T00:00:00").toISOString(), "2026-12-02T00:00:00.000Z");
  assert.equal(parseDeliveryDate("2026-12-02").toISOString(), "2026-12-02T00:00:00.000Z");
  assert.equal(parseDeliveryDate("no es fecha"), null);
});
