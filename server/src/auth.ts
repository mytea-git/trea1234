import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import * as cookie from "cookie";

export type AuthContext = { userId: string };

export function issueJwt(params: { secret: string; userId: string; expiresInSeconds: number }) {
  return jwt.sign({}, params.secret, { subject: params.userId, expiresIn: params.expiresInSeconds });
}

export function timingSafeEqualStr(a: string, b: string) {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function setAuthCookie(res: any, token: string) {
  const serialized = cookie.serialize("oc_jwt", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: true,
    maxAge: 60 * 60 * 24
  });
  res.setHeader("Set-Cookie", serialized);
}

export function clearAuthCookie(res: any) {
  const serialized = cookie.serialize("oc_jwt", "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: true,
    expires: new Date(0)
  });
  res.setHeader("Set-Cookie", serialized);
}

function readJwtFromRequest(req: { headers: Record<string, string | string[] | undefined> }) {
  const auth = req.headers.authorization;
  if (auth && typeof auth === "string") {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m?.[1]) return m[1].trim();
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader && typeof cookieHeader === "string") {
    const parsed = cookie.parse(cookieHeader);
    if (parsed.oc_jwt) return parsed.oc_jwt;
  }
  return null;
}

function readBasicFromRequest(req: { headers: Record<string, string | string[] | undefined> }) {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== "string") return null;
  const m = auth.match(/^Basic\s+(.+)$/i);
  if (!m?.[1]) return null;
  try {
    const raw = Buffer.from(m[1], "base64").toString("utf-8");
    const idx = raw.indexOf(":");
    if (idx < 0) return { user: raw, pass: "" };
    return { user: raw.slice(0, idx), pass: raw.slice(idx + 1) };
  } catch {
    return null;
  }
}

export function createAuthMiddleware(params: { jwtSecret: string; gatewayToken: string }) {
  return function requireAuth(req: any, res: any, next: any) {
    try {
      const jwtToken = readJwtFromRequest(req);
      if (jwtToken) {
        const decoded = jwt.verify(jwtToken, params.jwtSecret);
        const sub = typeof decoded === "object" && decoded && "sub" in decoded ? (decoded as any).sub : undefined;
        if (typeof sub === "string" && sub) {
          req.auth = { userId: sub } satisfies AuthContext;
          next();
          return;
        }
      }
      const basic = readBasicFromRequest(req);
      if (basic && timingSafeEqualStr(basic.pass || "", params.gatewayToken)) {
        req.auth = { userId: basic.user || "basic" } satisfies AuthContext;
        next();
        return;
      }
      res.status(401).json({ error: "unauthorized" });
    } catch {
      res.status(401).json({ error: "unauthorized" });
    }
  };
}

