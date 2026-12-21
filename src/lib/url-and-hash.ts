const TEXT_ENCODER = new TextEncoder();

export function sanitizeHttpUrl(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    if (parsed.username || parsed.password) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function isValidOptionalHttpUrl(raw: string | null | undefined): boolean {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return true;
  return Boolean(sanitizeHttpUrl(trimmed));
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(input));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export async function buildGravatarUrl(email: string | null | undefined): Promise<string> {
  const normalized = email?.trim().toLowerCase() ?? "";
  if (!normalized) return "";
  const hash = await sha256Hex(normalized);
  return `https://www.gravatar.com/avatar/${hash}?d=identicon&s=80`;
}

export function extractClientIp(headers: {
  get?: (name: string) => string | null | undefined;
}): string {
  const cfIp = headers.get?.("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const forwarded = headers.get?.("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return "anon";
}

export async function computeIpHash(ip: string, dayBucket?: string): Promise<string> {
  const bucket = dayBucket ?? new Date().toISOString().slice(0, 10);
  return sha256Hex(`${ip}|${bucket}|rin-guestbook`);
}

export function getAuthorInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const first = Array.from(trimmed)[0] ?? "?";
  return first.toUpperCase();
}
