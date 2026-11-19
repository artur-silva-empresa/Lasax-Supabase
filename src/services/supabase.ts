import { createClient, SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const isValidHttpUrl = (url: string): boolean => {
  if (!url || url === 'YOUR_SUPABASE_URL') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

export const isSupabaseConfigured =
  isValidHttpUrl(rawUrl) && Boolean(rawAnonKey) && rawAnonKey !== 'YOUR_SUPABASE_ANON_KEY';

const createNoopQueryBuilder = () => {
  const result = {
    data: null as any,
    error: { message: 'Supabase not configured', code: 'NO_SUPABASE' },
  };
  const builder: any = {
    select: () => builder,
    insert: () => builder,
    upsert: () => builder,
    update: () => builder,
    delete: () => builder,
    eq: () => builder,
    neq: () => builder,
    in: () => builder,
    not: () => builder,
    is: () => builder,
    gt: () => builder,
    gte: () => builder,
    lt: () => builder,
    lte: () => builder,
    order: () => builder,
    limit: () => builder,
    range: () => builder,
    single: () => Promise.resolve(result),
    maybeSingle: () => Promise.resolve(result),
    then: (onFulfilled: any, onRejected: any) => Promise.resolve(result).then(onFulfilled, onRejected),
    catch: (onRejected: any) => Promise.resolve(result).catch(onRejected),
  };
  return builder;
};

const createNoopChannel = () => {
  const ch: any = {
    on: () => ch,
    subscribe: () => ch,
    unsubscribe: () => Promise.resolve('ok'),
  };
  return ch;
};

const createNoopClient = (): SupabaseClient => {
  const noopClient: any = {
    from: () => createNoopQueryBuilder(),
    channel: () => createNoopChannel(),
    removeChannel: () => Promise.resolve('ok'),
    auth: {
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: { message: 'Supabase not configured' },
      }),
      signUp: async () => ({
        data: { user: null, session: null },
        error: { message: 'Supabase not configured' },
      }),
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  };
  return noopClient as SupabaseClient;
};

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey)
  : createNoopClient();

export const supabaseAuthAdmin: SupabaseClient = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : createNoopClient();
