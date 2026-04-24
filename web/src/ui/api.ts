import { clearJwt, getJwt } from "./auth";

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit) {
  const jwt = getJwt();
  const headers = new Headers(init?.headers || {});
  if (jwt) headers.set("authorization", `Bearer ${jwt}`);
  if (!headers.has("content-type") && init?.body && typeof init.body === "string") headers.set("content-type", "application/json");
  const res = await fetch(input, { ...init, headers, credentials: "include" });
  if (res.status === 401) {
    clearJwt();
    throw new Error("unauthorized");
  }
  return res;
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  const text = await res.text();
  if (!res.ok) throw new Error(text || `http_${res.status}`);
  return text ? (JSON.parse(text) as T) : ({} as T);
}

