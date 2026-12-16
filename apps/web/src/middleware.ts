// ---- Path: apps/web/src/middleware.ts ----
// §6.2 per-request nonce CSP. (Supabase session refresh is added with auth in a later module.)
import { NextResponse, type NextRequest } from "next/server";
import { API_ORIGIN, SUPABASE_ORIGIN, env, isDev } from "@/lib/env";

function makeNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function middleware(request: NextRequest) {
  const nonce = makeNonce();
  const turnstile = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? "https://challenges.cloudflare.com" : null;

  const apiHost = new URL(env.NEXT_PUBLIC_API_URL).host;
  const wsOrigin = `${isDev ? "ws" : "wss"}://${apiHost}`;

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // Framer Motion + KaTeX inline styles
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    `connect-src 'self' ${API_ORIGIN} ${wsOrigin} ${SUPABASE_ORIGIN} https://*.supabase.co wss://*.supabase.co https://huggingface.co https://*.hf.co${turnstile ? ` ${turnstile}` : ""}${isDev ? " ws://localhost:3000" : ""}`,
    `frame-src ${turnstile ?? "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.svg|favicon.ico|og.png|ort/).*)"],
};
