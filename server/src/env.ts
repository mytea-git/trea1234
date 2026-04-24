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

