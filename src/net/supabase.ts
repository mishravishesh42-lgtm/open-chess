import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const projectUrl = import.meta.env.VITE_SUPABASE_URL;
const anonymousKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isRealtimeConfigured = Boolean(projectUrl && anonymousKey);
let supabaseClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!projectUrl || !anonymousKey) throw new Error('Supabase is not configured.');
  if (!supabaseClient) {
    supabaseClient = createClient(projectUrl, anonymousKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 10 } },
      global: { headers: { 'x-open-chess-client': 'web-v1' } },
    });
  }
  return supabaseClient;
}
