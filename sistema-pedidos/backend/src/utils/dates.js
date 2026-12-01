// Convierte lo que manda un <input type="date"> ("2026-09-28") a un Date que Prisma
// acepte. Prisma rechaza el string crudo ("Expected ISO-8601 DateTime"), y a medianoche
// UTC la fecha se vería un día corrida en Argentina (UTC-3), así que las fechas
// "solo día" se guardan al MEDIODÍA UTC.
export const toDateOrUndefined = (value) => {
  if (value === undefined || value === null || value === "") return undefined;
  if (value instanceof Date) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T12:00:00.000Z`);
  return new Date(value);
};

const AR_TZ = "America/Argentina/Buenos_Aires";

// "YYYY-MM-DD" de hoy en Argentina (el servidor corre en UTC: a las 22 h de Argentina
// en el servidor ya es "mañana").
export const todayYmdArgentina = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: AR_TZ }).format(now);

// "YYYY-MM-DD" de una fecha de entrega. Las fechas de entrega son "solo día": el frontend
// manda "2026-12-02T00:00:00" y se guardan como ese día en UTC, así que se toma el día
// tal cual viene escrito (string) o su día UTC (Date guardado en la base).
export const deliveryYmd = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") {
    const m = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

// Fecha de entrega para guardar: el día elegido a medianoche UTC, sin importar la zona
// horaria del servidor (así se guardaron siempre en producción, con el servidor en UTC).
export const parseDeliveryDate = (value) => {
  const ymd = deliveryYmd(value);
  return ymd ? new Date(`${ymd}T00:00:00.000Z`) : null;
};

// La entrega tiene que ser de mañana en adelante, según el calendario argentino.
export const isDeliveryAfterToday = (value, now = new Date()) => {
  const ymd = deliveryYmd(value);
  return ymd !== null && ymd > todayYmdArgentina(now);
};

// Fecha de hoy según Argentina (el servidor corre en UTC), al mediodía UTC.
export const todayArgentina = () => {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());
  return new Date(`${ymd}T12:00:00.000Z`);
};
