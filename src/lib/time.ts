/** Business time is Asia/Kolkata: a fixed +05:30 offset with no DST. Safe on client and server. */
export const TZ = "Asia/Kolkata";
export const OPEN_MIN = 9 * 60;
export const CLOSE_MIN = 18 * 60;
export const OPERATING_MIN = CLOSE_MIN - OPEN_MIN; // 540
export const SLOT_STEP_MIN = 15;
export const BOOKING_HORIZON_DAYS = 60;
export const CUSTOMER_CANCEL_NOTICE_MIN = 120;
const OFFSET_MS = 330 * 60_000;

/** "YYYY-MM-DD" in IST. */
export const istDate = (d: Date | string = new Date()) =>
  new Date(new Date(d).getTime() + OFFSET_MS).toISOString().slice(0, 10);
/** Minutes after IST midnight. */
export const istMinutes = (d: Date | string) => {
  const s = new Date(new Date(d).getTime() + OFFSET_MS);
  return s.getUTCHours() * 60 + s.getUTCMinutes();
};
export const istToUtc = (date: string, minutes: number) =>
  new Date(Date.parse(`${date}T00:00:00+05:30`) + minutes * 60_000);
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: TZ, ...o });
export const formatTime = (d: string | Date) =>
  fmt({ hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(d));
export const formatDate = (d: string | Date) =>
  fmt({ weekday: "short", day: "numeric", month: "short" }).format(new Date(d));
export const formatInr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
