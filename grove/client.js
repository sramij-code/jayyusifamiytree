import { createClient } from "@supabase/supabase-js";
const url = GROVE_URL,
  key = GROVE_KEY;
export const db =
  url && key
    ? createClient(url, key, {
        auth: {
          storageKey: "grove-auth-v1",
          flowType: "pkce",
          detectSessionInUrl: false,
        },
      })
    : null;
