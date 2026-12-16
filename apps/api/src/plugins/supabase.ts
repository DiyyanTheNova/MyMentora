// ---- Path: /apps/api/src/plugins/supabase.ts ----
// The ONLY file allowed to construct Supabase clients (service role isolation, S-42).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import fp from "fastify-plugin";
import type { Env } from "../config/env";

export interface SupabaseFactory {
  /** Service-role client. Use ONLY for lesson_private, storage writes, RPCs. */
  admin: SupabaseClient;
  /** Anon-key client carrying the caller's JWT → RLS applies (S-21). */
  userClient: (jwt: string) => SupabaseClient;
}

declare module "fastify" {
  interface FastifyInstance {
    supabaseAdmin: SupabaseClient;
    userClient: (jwt: string) => SupabaseClient;
  }
}

const AUTH_OFF = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

export function createSupabaseFactory(env: Env): SupabaseFactory {
  return {
    admin: createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: AUTH_OFF }),
    userClient: (jwt) =>
      createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
        auth: AUTH_OFF,
        global: { headers: { Authorization: `Bearer ${jwt}` } },
      }),
  };
}

export const supabasePlugin = fp<{ env: Env; factory?: SupabaseFactory }>(async (app, { env, factory }) => {
  const f = factory ?? createSupabaseFactory(env);
  app.decorate("supabaseAdmin", f.admin);
  app.decorate("userClient", f.userClient);
});
