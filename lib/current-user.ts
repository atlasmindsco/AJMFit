/**
 * Current-user helper, backed by Supabase Auth.
 *
 * Studio pages call `getCurrentUserId()` to scope their data to the signed-in
 * client. It resolves the public.users.id linked to the current auth session
 * (users.auth_id = auth.uid()). RLS enforces the same boundary at the database.
 */
import { createClient } from '@/lib/supabase/client'

let known: { authId: string; id: string } | null = null
let asking: { authId: string; answer: Promise<string | null> } | null = null

/**
 * Who is signed in, read off this device rather than over the network.
 *
 * It decides which rows to ASK for and never what may be seen. The server
 * still checks the sign-in on every page load (middleware.ts), and the
 * database checks it again on every row, so a tampered session gets nothing.
 */
export async function getSignedInAuthId(): Promise<string | null> {
  const { data } = await createClient().auth.getSession()
  return data.session?.user.id ?? null
}

/** For the layout, which has just read this row, so no screen reads it again. */
export function rememberUserId(authId: string, id: string): void {
  known = { authId, id }
}

/**
 * Every screen starts here. It cost two round trips each time, one after the
 * other, before a screen could ask for anything of its own. Remembered against
 * the sign-in it belongs to, so a second person on the same phone is looked up
 * afresh. A failed lookup is not remembered.
 */
export async function getCurrentUserId(): Promise<string | null> {
  const authId = await getSignedInAuthId()
  if (!authId) return null
  if (known?.authId === authId) return known.id
  if (asking?.authId === authId) return asking.answer

  const answer = (async () => {
    const { data } = await createClient()
      .from('users')
      .select('id')
      .eq('auth_id', authId)
      .maybeSingle<{ id: string }>()
    if (data?.id) known = { authId, id: data.id }
    return data?.id ?? null
  })()
  asking = { authId, answer }
  try {
    return await answer
  } finally {
    if (asking?.answer === answer) asking = null
  }
}

export async function signOut(): Promise<void> {
  known = null
  const supabase = createClient()
  await supabase.auth.signOut()
}
