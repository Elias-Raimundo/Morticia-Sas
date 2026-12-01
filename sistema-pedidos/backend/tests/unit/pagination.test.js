import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePagination, paged } from "../../src/utils/pagination.js";

test("parsePagination calcula salto y tamaño", () => {
  assert.deepEqual(parsePagination({ page: "3", pageSize: "7" }), { page: 3, pageSize: 7, skip: 14, take: 7 });
});

test("parsePagination usa valores por defecto y pone topes", () => {
  assert.deepEqual(parsePagination({}, { defaultSize: 7 }), { page: 1, pageSize: 7, skip: 0, take: 7 });
  assert.equal(parsePagination({ page: "-4" }).page, 1);
  assert.equal(parsePagination({ page: "abc" }).page, 1);
  assert.equal(parsePagination({ pageSize: "100000" }, { maxSize: 50 }).pageSize, 50);
  assert.equal(parsePagination({ pageSize: "0" }, { defaultSize: 20 }).pageSize, 20);
  assert.equal(parsePagination({ page: "2.7" }).page, 2);
});

test("paged arma la respuesta con el total de páginas", () => {
  assert.deepEqual(paged(["a", "b"], 9, { page: 2, pageSize: 7 }), {
    items: ["a", "b"], total: 9, page: 2, pageSize: 7, totalPages: 2,
  });
  assert.equal(paged([], 0, { page: 1, pageSize: 7 }).totalPages, 1);
});
