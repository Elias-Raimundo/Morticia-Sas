import jwt from "jsonwebtoken";

// Sesión corta que se renueva sola mientras se usa el sistema:
//  - El token dura SESSION_HOURS (24 por defecto) desde la última vez que se renovó.
//  - Cada pedido al servidor con un token de más de REFRESH_AFTER_MINUTES (30) devuelve
//    uno nuevo en el encabezado X-Refreshed-Token, y el frontend lo reemplaza.
// Resultado: quien usa el sistema no tiene que volver a entrar, y una sesión abandonada
// (celular perdido, compu compartida) se vence sola en un día, no en una semana.
const numberFromEnv = (name, fallback, { min, max }) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

export const sessionSeconds = () => numberFromEnv("SESSION_HOURS", 24, { min: 1, max: 24 * 30 }) * 3600;
const refreshAfterSeconds = () => numberFromEnv("REFRESH_AFTER_MINUTES", 30, { min: 1, max: 24 * 60 }) * 60;

export const generateToken = (user) => {
  return jwt.sign(
    {
      id: user.id,
      role: user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: sessionSeconds() }
  );
};

// ¿Conviene darle un token nuevo? (decoded.iat en segundos, como viene en el token)
export const shouldRefresh = (decoded, nowMs = Date.now()) =>
  typeof decoded?.iat === "number" && nowMs / 1000 - decoded.iat >= refreshAfterSeconds();
