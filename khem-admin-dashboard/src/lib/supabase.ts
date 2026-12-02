import { createClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

const PLACEHOLDER_MARKER = 'your-project-url';

function normalizeSupabaseUrl(raw: string): string {
  if (!raw) return '';
  let url = raw.trim();
  url = url.replace(/\/+$/, '');
  url = url.replace(/\/rest\/v1\/?$/i, '');
  return url.replace(/\/+$/, '');
}

export const SUPABASE_URL = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL ?? '');
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

/**
 * Hard safety guard: the dashboard runs entirely in the browser, so a privileged key
 * here would be readable by anyone. Refuse to boot if one is detected.
 */
function assertNotServiceRoleKey(key: string): void {
  if (key.startsWith('sb_secret_')) {
    throw new Error('[KHEM] A Supabase SECRET key was found in VITE_SUPABASE_ANON_KEY. Use the publishable/anon key only.');
  }
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
      if (payload.role === 'service_role') {
        throw new Error('[KHEM] A service_role JWT was found in VITE_SUPABASE_ANON_KEY. Use the anon key only.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('[KHEM]')) throw err;
      // Not a decodable JWT — fine (e.g. sb_publishable_ keys).
    }
  }
}

assertNotServiceRoleKey(SUPABASE_ANON_KEY);

/** True once a real project URL + key are provided (not the template placeholder). */
export const isSupabaseConfigured =
  SUPABASE_URL.length > 0 &&
  SUPABASE_ANON_KEY.length > 0 &&
  !SUPABASE_URL.includes(PLACEHOLDER_MARKER) &&
  /^https?:\/\//.test(SUPABASE_URL);

export const supabase = createClient<Database>(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_ANON_KEY || 'missing-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'khem-admin-auth',
    },
  },
);
