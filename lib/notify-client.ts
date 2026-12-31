/**
 * Telling a client something, once.
 *
 * Every automated path in this app points at the coach. The client is emailed
 * when they apply, when they book a session, when they reset a password and
 * when they set a lifting record — and that is the complete list. In
 * particular, a coach can write a considered reply to a check-in and the client
 * finds out by happening to open the Messages tab, which makes real coaching
 * work look like no work at all.
 *
 * Server-only: uses the service-role client and the mail transport.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { sendMail } from '@/lib/email'

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const SITE = 'https://ajmfit.com'

export type NotifyKind =
  | 'coach_reply'
  | 'check_in_reply'
  | 'quiet_4d'
  | 'quiet_7d'
  | 'check_in_due'
  | 'training_day'
  | 'weekly_summary'
  | 'get_started'
  | 'still_not_started'
  | 'pick_a_program'
  /** Sent to the COACH, once per client ever, when they finish their first session. */
  | 'first_workout'

/**
 * Record that something was sent, and refuse to send it twice.
 *
 * `occurrenceKey` groups a repeating notification into one spell — for the
 * quiet ladder it is the date of the last logged workout, so the day-4 nudge
 * fires once per spell of inactivity rather than every day from day four
 * onward, which is how a helpful nudge becomes the reason someone turns
 * notifications off.
 *
 * A unique index enforces it in the database rather than here, because this
 * code will eventually be called from somewhere that forgets to check.
 */
async function claim(
  userId: string,
  kind: NotifyKind,
  channel: 'email' | 'push' | 'in_app',
  occurrenceKey: string | null
): Promise<boolean> {
  if (!occurrenceKey) return true
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const { error } = await admin
    .from('notifications_sent')
    .insert({ user_id: userId, kind, channel, occurrence_key: occurrenceKey })
  // A duplicate-key violation is the system working, not a failure.
  if (error?.code === '23505') return false
  // Anything else means we do not know, which is not the same as "already sent".
  if (error) throw error
  return true
}

/**
 * Give a claimed slot back when the email never happened.
 *
 * Found 24 December 2026. Claiming before sending is right -- it is what stops
 * two cron runs sending the same nudge twice. But two paths returned false
 * AFTER claiming: a client with no email address, and a send that threw. In
 * both the row stayed, so notifications_sent said the client had been emailed,
 * and because occurrence_key is unique that nudge could never be retried. One
 * failed send meant a client silently never heard from us again.
 *
 * A ledger that records emails which do not exist is worse than no ledger: it
 * is evidence that argues against going to look.
 *
 * Only the run holding the claim can reach this, because the unique index let
 * exactly one in, so there is no race to lose.
 */
async function unclaim(
  userId: string,
  kind: NotifyKind,
  channel: 'email' | 'push' | 'in_app',
  occurrenceKey: string | null
): Promise<void> {
  if (!occurrenceKey) return
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = createAdminClient() as any
    await admin
      .from('notifications_sent')
      .delete()
      .eq('user_id', userId)
      .eq('kind', kind)
      .eq('channel', channel)
      .eq('occurrence_key', occurrenceKey)
  } catch {
    console.warn('[notify-client] could not release the claim for', kind)
  }
}

/** Mark a send that has no natural occurrence to group by. */
async function record(userId: string, kind: NotifyKind, channel: 'email' | 'push' | 'in_app') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = createAdminClient() as any
    await admin.from('notifications_sent').insert({ user_id: userId, kind, channel })
  } catch {
    // The ledger is for us, not for them. Never fail a send over it.
  }
}

const shell = (title: string, body: string, cta: { href: string; label: string }) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f1420;padding:32px 0;font-family:Arial,Helvetica,sans-serif;">
  <tr><td align="center">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;padding:32px;">
      <tr><td>
        <p style="margin:0 0 4px;color:#F76B16;font-size:11px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;">AJM Fit</p>
        <h1 style="margin:0 0 16px;color:#1B2D50;font-size:22px;">${escapeHtml(title)}</h1>
        ${body}
        <a href="${cta.href}" style="display:inline-block;margin-top:24px;background:#1A7BFF;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold;font-size:14px;">${escapeHtml(cta.label)}</a>
      </td></tr>
    </table>
  </td></tr>
</table>`

/**
 * Your coach replied.
 *
 * The single highest-value message this app does not currently send, and the
 * cheapest: the reply is already written and already stored. Carries a short
 * excerpt rather than the whole thing, so the conversation still happens in
 * the app where the context lives.
 */
export async function notifyCoachReply(input: {
  userId: string
  excerpt: string
  aboutCheckIn?: boolean
}): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = createAdminClient() as any
    const { data: u } = await admin
      .from('users')
      .select('name, email')
      .eq('id', input.userId)
      .maybeSingle()
    const email = (u?.email as string) || ''
    if (!email) return false

    const first = String(u?.name ?? '').split(' ')[0]
    const kind: NotifyKind = input.aboutCheckIn ? 'check_in_reply' : 'coach_reply'
    const title = input.aboutCheckIn ? 'Anthony reviewed your check-in' : 'Anthony replied'

    // Trimmed, because the point is to bring them back to the thread rather
    // than to move the conversation into their inbox.
    const excerpt = input.excerpt.trim().slice(0, 240)
    const body = `
      <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${first ? `${escapeHtml(first)}, ` : ''}${input.aboutCheckIn ? 'your check-in has a reply.' : 'you have a new message.'}</p>
      <blockquote style="margin:0;padding:12px 16px;border-left:3px solid #1A7BFF;background:#F7F9FC;color:#1B2D50;font-size:15px;line-height:1.6;">${escapeHtml(excerpt)}${input.excerpt.length > 240 ? '…' : ''}</blockquote>`

    await sendMail({
      to: email,
      subject: title,
      text: `${title}\n\n${excerpt}\n\n${SITE}/studio/messages`,
      html: shell(title, body, { href: `${SITE}/studio/messages`, label: 'Read and reply' }),
    })
    await record(input.userId, kind, 'email')
    return true
  } catch (err) {
    // Best effort, always. A mail failure must never break the coach's reply.
    console.error('[notify-client] coach reply failed:', err)
    return false
  }
}

/**
 * A reminder, sent once.
 *
 * Email rather than push, deliberately. Server push needs VAPID keys and a
 * stored subscription per client, and — more to the point — permission is only
 * ever asked inside the workout screen, so the clients who most need a nudge
 * are exactly the ones who have never been asked. Four of eleven have never
 * opened a workout at all. Email reaches everyone today.
 *
 * Every message names one thing to do. None of them counts the misses, and none
 * of them is signed as though Anthony wrote it: a templated line in his voice
 * spends the trust that makes his real messages land.
 */
/* WHY A WORD AND NOT A BOOLEAN.

 * This returned false for three unrelated reasons: the nudge had already
 * gone out today (the dedupe working exactly as intended), the client has no
 * email address on file, and the send actually failed. The caller collapsed
 * all three into one count of successes, so the only line anybody reads --
 * the cron_runs summary -- could not tell "nothing needed doing" from
 * "every single send failed".
 *
 * That is not hypothetical. For 25 days this job logged "0 at their hour, 0
 * sent" with ok: true while reaching nobody at all, and the line was true
 * every time. A summary that reads the same whether the system worked or
 * collapsed is the reason nobody looked. */
export type ReminderOutcome = 'sent' | 'already_sent' | 'no_email' | 'failed'

export async function sendReminder(input: {
  userId: string
  kind: NotifyKind
  occurrenceKey: string
  daysQuiet: number
  /** Next session's name, when the rotation knows it. */
  nextSession?: string | null
  /** Their best set last time out, for the day-7 message. */
  lastLift?: { exercise: string; weight: number; reps: number } | null
  /** Sessions this week and last, for the weekly summary's comparison. */
  sessionsThisWeek?: number
  sessionsLastWeek?: number
}): Promise<ReminderOutcome> {
  // Claim first. If another run already sent this, the insert fails and we
  // stop here rather than sending a second copy.
  let claimed: boolean
  try {
    claimed = await claim(input.userId, input.kind, 'email', input.occurrenceKey)
  } catch (err) {
    console.error('[notify-client] could not claim the send:', err)
    return 'failed'
  }
  if (!claimed) return 'already_sent'

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = createAdminClient() as any
    const { data: u, error: userErr } = await admin
      .from('users')
      .select('name, email')
      .eq('id', input.userId)
      .maybeSingle()
    if (userErr) throw userErr
    const email = (u?.email as string) || ''
    if (!email) {
      // Claimed, but there is nobody to send to. Give it back.
      await unclaim(input.userId, input.kind, 'email', input.occurrenceKey)
      return 'no_email'
    }
    const first = String(u?.name ?? '').split(' ')[0]
    const hi = first ? `${escapeHtml(first)}, ` : ''
    const session = input.nextSession ? escapeHtml(input.nextSession) : 'Your next session'

    let subject: string
    let body: string
    let cta = { href: `${SITE}/studio`, label: 'Open your workout' }

    /* NEVER TRAINED.

       Ten of the eighteen people who have signed up have never logged a set,
       and all ten of them were sent nothing at all — the quiet ladder below
       keys off the last workout, and somebody with no workouts has no last
       one. Six of them never heard from Anthony either. These two messages
       are the whole of the fix, and what they must not be is a telling-off:
       somebody who paid and then did not start already knows. */
    if (input.kind === 'get_started') {
      subject = input.nextSession ? `${input.nextSession} is ready when you are` : 'Your program is ready'
      cta = { href: `${SITE}/studio/programs`, label: 'See your first session' }
      body = `
        <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${hi}your program is built and ${session.charAt(0).toLowerCase() + session.slice(1)} is the first one.</p>
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">Every exercise has a demo, and the app writes down the weights for you, so there is nothing to work out beforehand.</p>`
    } else if (input.kind === 'pick_a_program') {
      /* Never trained AND nothing assigned. Only ever sent to a Blueprint
         client, because they are the ones who choose their own — a coached
         client with no program is Anthony's job and gets nothing from the
         app about it. So this names no session: there isn't one yet. */
      subject = 'Pick your first program'
      cta = { href: `${SITE}/studio/programs`, label: 'Browse programs' }
      body = `
        <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${hi}you have not picked a program yet, so there is nothing in the app waiting for you.</p>
        <p style="margin:0 0 12px;color:#1B2D50;font-size:15px;line-height:1.6;">That is one choice and it takes a minute. Pick one from the library, or build your own.</p>
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">After that the app tells you what to do each session, including what weights to use.</p>`
    } else if (input.kind === 'still_not_started') {
      /* Day six. The honest reason a first session does not happen is almost
         never motivation — it is that the hour it needs was not there. So
         this points at the thing that fixes that, which is a real feature
         sitting above the Start button, not a pep talk. */
      subject = 'Twenty minutes counts'
      cta = { href: `${SITE}/studio/programs`, label: 'Start a short one' }
      body = `
        <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${hi}you have not started yet, and that is usually about time rather than anything else.</p>
        <p style="margin:0 0 12px;color:#1B2D50;font-size:15px;line-height:1.6;">There is a <strong>Short on time?</strong> row above the Start button. Tap <strong>20 min</strong> and the session is cut to fit — the main lift stays, the rest waits for next time.</p>
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">That is a real session. It is how most weeks go.</p>`
    } else if (input.kind === 'quiet_4d') {
      subject = `${input.nextSession ?? 'Your next session'} is still next`
      body = `
        <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${hi}${session} is still next up.</p>
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">Nothing's lost — your program picks up exactly where you left it.</p>`
    } else if (input.kind === 'quiet_7d') {
      subject = "It's been a week"
      // The one fact worth carrying: their own best lift. Already computed for
      // the progression engine, and it turns a guilt trigger into a reason.
      const lift = input.lastLift
        ? `<p style="margin:0 0 12px;color:#1B2D50;font-size:15px;line-height:1.6;">Last time out you hit <strong>${escapeHtml(input.lastLift.exercise)} ${input.lastLift.weight} lb × ${input.lastLift.reps}</strong>.</p>`
        : ''
      body = `
        <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${hi}it's been a week since your last session.</p>
        ${lift}
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">${session} is waiting whenever you're ready.</p>`
    } else if (input.kind === 'training_day') {
      subject = `${input.nextSession ?? 'Training'} today`
      body = `
        <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${hi}today's a training day.</p>
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">${session} is up next.</p>`
    } else if (input.kind === 'weekly_summary') {
      // Only ever sent when they trained, and the comparison is the whole
      // point: "here is what you did" is a report nobody opens twice.
      const now = input.sessionsThisWeek ?? 0
      const before = input.sessionsLastWeek ?? 0
      const verdict =
        before === 0
          ? `${now} ${now === 1 ? 'session' : 'sessions'} last week.`
          : now > before
            ? `${now} ${now === 1 ? 'session' : 'sessions'} last week, up from ${before}.`
            : now === before
              ? `${now} ${now === 1 ? 'session' : 'sessions'} last week, same as the week before.`
              : `${now} ${now === 1 ? 'session' : 'sessions'} last week, down from ${before}.`
      subject = verdict
      body = `
        <p style="margin:0 0 12px;color:#1B2D50;font-size:17px;line-height:1.5;font-weight:bold;">${escapeHtml(verdict)}</p>
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">${session} starts the new week.</p>`
    } else {
      subject = 'Weekly check-in'
      cta = { href: `${SITE}/studio/check-in`, label: 'Check in' }
      body = `
        <p style="margin:0 0 12px;color:#475569;font-size:15px;line-height:1.6;">${hi}how did the week go?</p>
        <p style="margin:0;color:#475569;font-size:15px;line-height:1.6;">Two minutes, and it's what Anthony uses to decide what changes next week.</p>`
    }

    await sendMail({
      to: email,
      subject,
      text: `${subject}\n\n${cta.href}`,
      html: shell(subject, body, cta),
    })
    return 'sent'
  } catch (err) {
    console.error('[notify-client] reminder failed:', err)
    // The slot was claimed and no email went out. Release it so the next run
    // can try again, rather than marking this client done forever.
    await unclaim(input.userId, input.kind, 'email', input.occurrenceKey)
    return 'failed'
  }
}

export { claim as claimNotification }
