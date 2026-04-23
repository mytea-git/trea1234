import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import * as cookie from "cookie";
import { z } from "zod";

const JwtPayloadSchema = z.object({
  sub: z.string(),
  iat: z.number(),
  exp: z.number()
});

export type AuthContext = { userId: string };

export function issueJwt(params: { secret: string; userId: string; expiresInSeconds: number }) {
  return jwt.sign({}, params.secret, {
    subject: params.userId,
    expiresIn: params.expiresInSeconds
  });
}

export function readJwtFromRequest(req: { headers: Record<string, string | string[] | undefined> }) {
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

export function verifyJwt(secret: string, token: string): AuthContext {
  const decoded = jwt.verify(token, secret);
  const parsed = JwtPayloadSchema.safeParse(decoded);
  if (!parsed.success) throw new Error("Invalid token");
  const sub = typeof decoded === "object" && decoded && "sub" in decoded ? (decoded as any).sub : undefined;
  if (!sub || typeof sub !== "string") throw new Error("Invalid token");
  return { userId: sub };
}

export function timingSafeEqualStr(a: string, b: string) {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function createAuthMiddleware(params: { jwtSecret: string }) {
  return function requireJwt(req: any, res: any, next: any) {
    try {
      const token = readJwtFromRequest(req);
      if (!token) {
        res.status(401).json({ error: "unauthorized" });
        return;
      }
      req.auth = verifyJwt(params.jwtSecret, token);
      next();
    } catch {
      res.status(401).json({ error: "unauthorized" });
    }
  };
}

export function setAuthCookie(res: any, token: string) {
  const serialized = cookie.serialize("oc_jwt", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: false,
    maxAge: 60 * 60 * 24
  });
  res.setHeader("Set-Cookie", serialized);
}

export function clearAuthCookie(res: any) {
  const serialized = cookie.serialize("oc_jwt", "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: false,
    expires: new Date(0)
  });
  res.setHeader("Set-Cookie", serialized);
}

