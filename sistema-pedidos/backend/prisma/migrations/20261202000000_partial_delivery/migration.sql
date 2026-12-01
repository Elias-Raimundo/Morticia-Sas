-- Entregas parciales: cuánto se entregó de cada línea, cuándo y si hubo faltantes.
ALTER TABLE "OrderItem" ADD COLUMN "deliveredQuantity" INTEGER;
ALTER TABLE "Order" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "hasShortage" BOOLEAN NOT NULL DEFAULT false;
