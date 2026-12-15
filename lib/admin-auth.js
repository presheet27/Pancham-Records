import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://pmjjrvfeziebptxbqbjp.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_dxnJ_NPplixW-eA8lgQNGg_-xHvNuUG';

export class AdminAuthError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function getAdminSupabase(req) {
  const authorization = req.headers.authorization || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new AdminAuthError('A signed-in admin session is required.', 401);
  const accessToken = match[1];
  const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  if (authError || !authData?.user) throw new AdminAuthError('Your admin session is invalid or expired. Sign in again.', 401);
  const { data: admin, error: adminError } = await supabase.from('admin_users').select('user_id').eq('user_id', authData.user.id).maybeSingle();
  if (adminError) throw new Error('Could not verify admin access.');
  if (!admin) throw new AdminAuthError('This account is not approved for admin data.', 403);
  return { supabase, user: authData.user };
}
