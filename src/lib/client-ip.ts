// Visitor IP for rate limits and the activity log. Traefik sets X-Real-Ip from the real
// connection, while the first X-Forwarded-For entry can be typed by the client, so X-Real-Ip
// comes first (otherwise anyone could dodge a rate limit by sending a new X-Forwarded-For).
export function clientIp(h: Headers): string {
  const real = h.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = h.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return forwarded?.length ? forwarded[forwarded.length - 1] : "unknown";
}
