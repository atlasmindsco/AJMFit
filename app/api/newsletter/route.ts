import { NextRequest, NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/request-body'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendMail, escapeHtml } from '@/lib/email'

// Kit (formerly ConvertKit), Brains & Gains newsletter.
// Signup flow: create subscriber -> add to welcome sequence (fires the welcome
// email) -> tag so they receive the weekly Thursday broadcasts.
const KIT_API_KEY = process.env.KIT_API_KEY || ''
const KIT_WELCOME_SEQUENCE_ID = process.env.KIT_WELCOME_SEQUENCE_ID || '2800010'
const KIT_BG_TAG_ID = process.env.KIT_BG_TAG_ID || '20490383'
const KIT_BASE = 'https://api.kit.com/v4'

function kitFetch(path: string, body: unknown) {
  return fetch(`${KIT_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Kit-Api-Key': KIT_API_KEY,
    },
    body: JSON.stringify(body),
  })
}

export async function POST(req: NextRequest) {
  try {
    const read = await readJsonBody(req)
    if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status })
    const { email, first_name } = (read.json ?? {}) as { email?: string; first_name?: string }

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return NextResponse.json({ error: 'A valid email is required' }, { status: 400 })
    }

    const firstName = typeof first_name === 'string' ? first_name.trim() : ''
    if (!firstName) {
      return NextResponse.json({ error: 'A first name is required' }, { status: 400 })
    }

    if (!KIT_API_KEY) {
      console.error('Missing KIT_API_KEY environment variable')
      return NextResponse.json({ error: 'Newsletter service not configured' }, { status: 500 })
    }

    // 1) Create (or upsert) the subscriber.
    const createRes = await kitFetch('/subscribers', { email_address: email, first_name: firstName })
    if (!createRes.ok) {
      const err = await createRes.text()
      console.error('Kit create subscriber failed:', createRes.status, err)
      return NextResponse.json({ error: 'Failed to subscribe' }, { status: 502 })
    }

    // 2) Add to the welcome sequence + 3) tag. The visitor's signup still
    //    succeeds (they exist as a subscriber), but a failure here means NO
    //    welcome email and NO Thursday issues, which is invisible unless we
    //    alert the coach. This is exactly what happens when the Kit paid plan
    //    lapses (free plan disables sequences), so it must not be silent.
    const [seqRes, tagRes] = await Promise.all([
      kitFetch(`/sequences/${KIT_WELCOME_SEQUENCE_ID}/subscribers`, { email_address: email }),
      kitFetch(`/tags/${KIT_BG_TAG_ID}/subscribers`, { email_address: email }),
    ])
    if (!seqRes.ok || !tagRes.ok) {
      const seqErr = seqRes.ok ? '' : `sequence add failed (HTTP ${seqRes.status})`
      const tagErr = tagRes.ok ? '' : `tag failed (HTTP ${tagRes.status})`
      console.error('Kit post-signup step failed:', seqErr, tagErr)
      /* ONE REQUEST USED TO MEAN ONE EMAIL TO ANTHONY.

         This endpoint takes no authentication and had no limit of any kind,
         and this branch emailed him on every failing request. The failure it
         reports is almost always that the Kit plan has lapsed, which
         disables sequences -- the comment above says so -- and that is a
         GLOBAL, persistent condition, not a fact about one signup. So
         whenever Kit is in that state, every single POST to a public URL
         put another identical message in his inbox, and anyone could send
         as many as they liked.

         One email saying the plan has lapsed is worth reading. Five hundred
         are an attack on the person they are meant to help, and the surest
         way to teach him to ignore the next one.

         Every failure is now recorded, which is new -- until today nothing
         was written down at all, so there is no way to tell how long this
         has been failing. The email is sent at most once an hour, and says
         how many signups it covers rather than naming one.

         Check-then-insert is not atomic, so a burst landing in the same
         instant could still produce two or three. The race-free way needs a
         unique index, and the table that has one (notifications_sent) is
         keyed to a users row -- which the coach does not have. Two emails an
         hour instead of thousands is the fix; airtight needs a migration and
         is not worth one. */
      /* ops_action_log has only ever been written from the untyped ops
         scripts, so it is not in the generated types. Same cast the cron
         routes use for the same reason. */
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const log = createAdminClient() as any
      const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
      let failuresThisHour = 1
      let alreadyAlerted = true
      /* supabase-js RETURNS its errors, it does not throw them, so a bare
         try/catch around these would catch nothing at all and a failed read
         would look like a clean zero. Every result is checked. */
      try {
        const recorded = await log.from('ops_action_log').insert({
          actor: 'newsletter',
          action: 'newsletter_kit_failed',
          target: email,
          summary: [seqErr, tagErr].filter(Boolean).join(', '),
        })
        if (recorded.error) console.error('Newsletter failure not recorded:', recorded.error)

        const [alerts, fails] = await Promise.all([
          log
            .from('ops_action_log')
            .select('id', { count: 'exact', head: true })
            .eq('action', 'newsletter_kit_alerted')
            .gte('created_at', hourAgo),
          log
            .from('ops_action_log')
            .select('id', { count: 'exact', head: true })
            .eq('action', 'newsletter_kit_failed')
            .gte('created_at', hourAgo),
        ])
        if (alerts.error || fails.error) {
          /* Cannot tell whether he has already been told. Staying quiet would
             mean a broken newsletter nobody hears about, so send: one extra
             email beats silence. */
          console.error('Newsletter alert history unreadable:', alerts.error ?? fails.error)
          alreadyAlerted = false
          failuresThisHour = 1
        } else {
          alreadyAlerted = (alerts.count ?? 0) > 0
          failuresThisHour = fails.count ?? 1
        }
      } catch (logErr) {
        /* A genuine throw -- the network, not PostgREST. Same reasoning. */
        console.error('Newsletter failure could not be recorded:', logErr)
        alreadyAlerted = false
        failuresThisHour = 1
      }

      if (alreadyAlerted) {
        return NextResponse.json({ success: true })
      }

      try {
        await log
          .from('ops_action_log')
          .insert({ actor: 'newsletter', action: 'newsletter_kit_alerted', summary: `${failuresThisHour} in the hour` })
      } catch {
        /* The alert still goes out; the worst case is another one next hour. */
      }

      try {
        await sendMail({
          to: 'anthony@ajmfit.com',
          subject:
            failuresThisHour === 1
              ? `Newsletter problem: ${email} signed up but will not get emails`
              : `Newsletter problem: ${failuresThisHour} people signed up but will not get emails`,
          html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1B2D50;">
            <h2 style="color:#1B2D50;">A newsletter signup needs your attention</h2>
            <p style="color:#475569;line-height:1.6;"><strong>${failuresThisHour === 1 ? `${escapeHtml(firstName)} (${escapeHtml(email)})` : `${failuresThisHour} people`}</strong> subscribed on the website in the last hour, but Kit refused to start their welcome emails (${[seqErr, tagErr].filter(Boolean).join(', ')}). They will not receive anything until this is fixed.</p>
            <p style="color:#1B2D50;font-weight:bold;">What to do next:</p>
            <ol style="color:#475569;line-height:1.8;">
              <li>Log into Kit at <a href="https://app.kit.com">app.kit.com</a> and check <strong>Billing</strong>. If the plan shows as Free or expired, renew the Creator plan. This is the usual cause.</li>
              <li>Then open <strong>Subscribers</strong>, find <strong>${escapeHtml(email)}</strong>, and add them to the <strong>Brains and Gains Welcome</strong> sequence and the <strong>Brains and Gains</strong> tag.</li>
              <li>Reply to this email if you get stuck and Shane can sort it out.</li>
            </ol>
          </div>`,
        })
      } catch (alertErr) {
        console.error('Newsletter ops alert failed to send:', alertErr)
      }
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('Newsletter signup error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
