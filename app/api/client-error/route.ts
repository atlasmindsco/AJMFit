import { NextResponse } from 'next/server'
import { z } from 'zod'

import { readJsonBody } from '@/lib/request-body'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordError, MAX_MESSAGE_CHARS, MAX_STACK_CHARS } from '@/lib/error-log'

/**
 * Where a broken screen reports itself.
 *
 * Until now a render error showed app/error.tsx -- a decent page that says the
 * client's money is safe -- and told nobody it had happened. The client closed
 * the tab and that was the end of it. This is the other half: the boundary
 * posts here, and the error lands in ops_action_log where it can be read.
 *
 * PUBLIC ON PURPOSE, because an error in the root layout fires before any
 * session is available, so requiring auth would lose exactly the worst errors.
 * That makes this an endpoint anybody can post to, so it is built like one:
 *
 *   - readJsonBody caps the body BEFORE parsing, so a large payload is
 *     rejected rather than read into memory. A rate limit that runs after the
 *     body is read protects nothing.
 *   - zod caps every field again, and the error log truncates a third time.
 *   - It always answers 204, whatever happened. A reporter that tells a
 *     stranger whether their payload was accepted is a probe; and the browser
 *     has nothing useful to do with the answer either way.
 *   - Nothing it stores comes back out of any endpoint.
 *
 * NOT RATE LIMITED BY IP, and that is a deliberate gap worth naming: the only
 * counter available would be another table read per request, which costs more
 * than the row it saves. The caps above bound what a flood can do -- short
 * rows in a table nobody serves -- and cron_runs already carries the signal
 * that matters most. If it is ever abused, the fix is a counter here.
 */

const Body = z.object({
  where: z.string().min(1).max(80),
  message: z.string().min(1).max(MAX_MESSAGE_CHARS),
  stack: z.string().max(MAX_STACK_CHARS).optional().nullable(),
  /* The digest Next.js attaches to a server error, which is how a browser
     report can be tied to a server log line. Not a secret and not personal. */
  digest: z.string().max(80).optional().nullable(),
  scope: z.enum(['browser', 'render']),
})

export async function POST(request: Request) {
  const body = await readJsonBody(request)
  if (!body.ok) return new NextResponse(null, { status: 204 })

  const parsed = Body.safeParse(body.json)
  if (!parsed.success) return new NextResponse(null, { status: 204 })

  const { where, message, stack, digest, scope } = parsed.data

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = createAdminClient() as any
    await recordError(admin, {
      scope,
      where: digest ? `${where} (${digest})` : where,
      message,
      stack: stack ?? null,
      /* No user id: this route is unauthenticated, so any id in the body would
         be a claim by the sender rather than a fact. An id that can be forged
         is worse than no id, because it looks like evidence. */
      userId: null,
    })
  } catch {
    /* Reporting an error must never raise one. */
  }

  return new NextResponse(null, { status: 204 })
}
