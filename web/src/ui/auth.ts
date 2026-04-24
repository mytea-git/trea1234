const KEY = "oc_jwt";

export function getJwt() {
  return sessionStorage.getItem(KEY);
}

export function setJwt(v: string) {
  sessionStorage.setItem(KEY, v);
}

export function clearJwt() {
  sessionStorage.removeItem(KEY);
}

