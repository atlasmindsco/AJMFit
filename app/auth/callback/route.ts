import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { safeNextPath } from '@/lib/safe-redirect'

/**
 * OAuth/PKCE callback. Supabase invite + password-reset emails link here with a
 * `code`; we exchange it for a session cookie, then forward to `next`
 * (defaults to the set-password page for invites/resets).
 *
 * `next` is reduced to a path on this site first. Resolving it as a URL let
 * `?next=https://elsewhere` or `?next=//elsewhere` send a freshly signed-in
 * person off the site. See lib/safe-redirect.ts.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const next = safeNextPath(url.searchParams.get('next'))

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(new URL(next, url.origin))
    }
  }

  // Bad or expired link.
  return NextResponse.redirect(
    new URL('/members?error=link_expired', url.origin)
  )
}
