// ---- Path: apps/web/src/components/hero/ApiWarmup.tsx ----
"use client";

// §4.3: the landing page wakes the Render instance. Fire-and-forget; failures are irrelevant.
import { useEffect } from "react";
import { env } from "@/lib/env";

export function ApiWarmup() {
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${env.NEXT_PUBLIC_API_URL}/health`, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      signal: controller.signal,
    }).catch(() => undefined);
    return () => controller.abort();
  }, []);

  return null;
}
