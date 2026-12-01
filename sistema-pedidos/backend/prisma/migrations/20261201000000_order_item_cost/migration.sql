-- Costo congelado en cada línea de pedido (para calcular la ganancia real) y
-- último costo de compra del producto (el costo "internalPrice" pasa a ser promedio ponderado).
ALTER TABLE "OrderItem" ADD COLUMN "unitCost" DOUBLE PRECISION;
ALTER TABLE "Product" ADD COLUMN "lastCost" DOUBLE PRECISION;

-- Hasta ahora el costo de cada producto era el de la última compra: se toma como punto de partida.
UPDATE "Product" SET "lastCost" = "internalPrice" WHERE "internalPrice" IS NOT NULL;
