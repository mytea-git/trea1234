import crypto from "node:crypto";

export function getGatewayToken() {
  const v = process.env.GATEWAY_TOKEN?.trim();
  if (!v) throw new Error("GATEWAY_TOKEN is required");
  return v;
}

export function getJwtSecret() {
  const v = process.env.JWT_SECRET?.trim();
  if (v) return v;
  return crypto.randomBytes(32).toString("hex");
}

export function getPublicBaseUrl(req: { protocol?: string; get?: (h: string) => string | undefined }) {
  const env = process.env.PUBLIC_BASE_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const host = req.get?.("host");
  const proto = req.get?.("x-forwarded-proto") || req.protocol || "http";
  if (!host) return "";
  return `${proto}://${host}`;
}

