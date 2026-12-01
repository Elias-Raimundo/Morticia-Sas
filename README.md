# Morticia-SAS

Sistema web para gestión de pedidos y clientes.

Permite a los clientes crear pedidos y a los administradores gestionar productos, clientes, saldos y estadísticas.

---

#   Autor

Elias Raimundo

---

# Tecnologías utilizadas

Frontend
- Next.js
- React
- TailwindCSS

Backend
- Node.js
- Express

Base de datos
- PostgreSQL
- Prisma ORM
- Supabase

Infraestructura
- Frontend: Vercel
- Backend: Render
- Base de datos: Supabase

---

# Funcionalidades

Clientes
- Registro de usuarios
- Inicio de sesión
- Crear pedidos
- Historial de pedidos
- Visualizar saldos

Administración
- Gestión de productos
- Balance de clientes
- Registro de pagos
- Visualización de pedidos
- Estadísticas de ventas
- Productos más vendidos

Sistema
- Generación de pedidos en PDF
- Aplicación instalable en celular (PWA)
- Interfaz responsive para móvil

---

# Arquitectura

Frontend → Vercel  
Backend → Render  
Base de datos → Supabase

---


---

# Pruebas automáticas

Dentro de `sistema-pedidos/backend`:

```bash
# Cálculos (precios, descuentos, costo promedio, fechas, ganancia). No necesitan base.
npm test

# Pedidos, saldos, stock, compras y cuotas contra una base PostgreSQL de PRUEBAS.
# Cada prueba vacía la base: el nombre tiene que contener "test" o no se ejecuta.
docker compose up -d                       # Postgres local en el puerto 5434
docker exec pedidos_db createdb -U postgres pedidos_test
DATABASE_URL=postgresql://postgres:postgres@localhost:5434/pedidos_test npx prisma migrate deploy
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5434/pedidos_test npm run test:db
```
