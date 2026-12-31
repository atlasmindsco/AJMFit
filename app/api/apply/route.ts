import { NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/request-body'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendMail, applicationNotificationHTML, escapeHtml } from '@/lib/email'
import { applyLimitVerdict, type ApplyCounts } from '@/lib/apply-limits'
import { generateTempPassword } from '@/lib/temp-password'

/* A fourth copy of the plan names used to live here, typed Record<string,
   string> — so unlike the other copies it produced no type error when a plan
   was added, and an applicant on the new plan would have been emailed
   "undefined" as the thing they had just applied for. One source now. */
import { TIER_LABELS, TIERS_ON_SALE, type Tier } from '@/lib/stripe/catalog'
const COACH_EMAIL = 'anthony@ajmfit.com'

/**
 * Public application submission. Runs server-side with the service-role key so
 * the browser needs no write access to the (now RLS-protected) users /
 * applications tables. Creates or updates a *pending* user by email and stores
 * the application snapshot. No auth account is created here, that happens when
 * the trainer approves and the client is invited.
 */
/* CEILINGS, NOT JUST FLOORS.

   Every field here had a .min() and no .max(), and equipment was an
   unbounded array of unbounded strings. The form has no maxLength on any
   input either, so nothing capped this at any layer. The installed zod
   (3.25.76) carries GHSA-mrhx-c7xc-m3w5 -- memory exhaustion while
   validating oversized constrained collections -- and this is the one public,
   unauthenticated form every client came through.

   readJsonBody caps the request at 64 KB before any of this runs, which is
   the real defence. These bounds are the second layer, and they also stop a
   40,000-character answer reaching the applications table and the email that
   goes to Anthony. Generous on purpose: the longest sensible answer to any
   of these is still far inside them. */
const bodySchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(254),
  phone: z.string().min(7).max(40),
  goals: z.string().min(10).max(4000),
  equipment: z.array(z.string().max(80)).min(1).max(40),
  healthLimitations: z.string().max(4000).optional().nullable(),
  availability: z.string().min(5).max(2000),
  /* TYPED OUT, AND SO IT ROTTED -- the same way the identical list in
     IntakeForm did, and it was missed when that one was fixed. The form
     offered four plans and read TIERS_ON_SALE; this schema still allowed
     three. Choosing The Momentum passed validation in the browser and was
     then rejected here with 422 "Please check your answers and try again."
     Nothing was wrong with their answers, and no answer would have worked:
     a $154/month plan with an application form that could not be submitted.

     Read from the catalog, so a plan that goes on sale is applicable for on
     the day it does. The matching CHECK constraint on public.applications
     is 20261212_applications_allow_momentum.sql, and verify-buy-paths now
     reads all three layers rather than only the form. */
  tier: z.enum(TIERS_ON_SALE as [Tier, ...Tier[]]),
  billingCycle: z.enum(['monthly', 'weekly']),
  referral: z.string().max(200).optional().nullable(),
})

export async function POST(request: Request) {
  /* Size first, before anything parses it. The rate limit further down
     cannot help here -- it counts rows in `applications` and needs the
     parsed email to do it, so an oversized body would reach zod long before
     the limiter is consulted. */
  const read = await readJsonBody(request)
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status })
  const json: unknown = read.json

  const parsed = bodySchema.safeParse(json)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please check your answers and try again.' },
      { status: 422 }
    )
  }
  const data = parsed.data

  // The hand-written Database types resolve typed inserts to `never`; the rest
  // of the codebase casts for the same reason.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any

  // 1. Create or update the user by email WITHOUT clobbering their status.
  //    A blind upsert here once downgraded ACTIVE (paying) members back to
  //    'pending' when they re-submitted the public form, locking them out at
  //    the paywall and opening a double-subscribe path. Rules:
  //      - new email            -> insert as 'pending'
  //      - existing 'cancelled' -> back to 'pending' (declined/churned re-apply)
  //      - existing active/paused/pending -> keep status; refresh name/phone only
  const email = data.email.toLowerCase()
  const { data: existing, error: findErr } = await db
    .from('users')
    .select('id, status')
    .eq('email', email)
    .maybeSingle()

  if (findErr) {
    return NextResponse.json(
      { error: 'Could not save your application. Please try again.' },
      { status: 500 }
    )
  }

  /* How much of this form one stranger may use. See lib/apply-limits for why
     the numbers are so large; in short, the busiest hour this form has ever
     had held one application, and a Blueprint submission emails a password to
     whatever address was typed in. Nothing stopped that running in a loop.

     Placed here on purpose: after the user lookup, so a repeat can be counted
     against the person, and before the first WRITE, so a rejected flood
     leaves no rows and sends no mail.

     Counted, not remembered. This runs serverless, where an in-process
     counter resets on every cold start and disagrees between instances. */
  let counts: ApplyCounts | null = null
  try {
    const hourAgo = new Date(Date.now() - 3600_000).toISOString()
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
    const [{ count: lastHour }, personDay] = await Promise.all([
      db.from('applications').select('id', { count: 'exact', head: true }).gte('created_at', hourAgo),
      existing?.id
        ? db
            .from('applications')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', existing.id)
            .gte('created_at', dayAgo)
        : Promise.resolve({ count: 0 }),
    ])
    counts = { lastHour: lastHour ?? 0, personLastDay: personDay?.count ?? 0 }
  } catch {
    /* A COUNT that failed is a reason to let an application through, never to
       lose one. counts stays null and the verdict is ok. */
  }
  const verdict = applyLimitVerdict(counts)
  if (!verdict.ok) {
    console.warn('[apply] rate limited', JSON.stringify(counts))
    return NextResponse.json({ error: verdict.message }, { status: 429 })
  }

  let userId: string
  if (!existing) {
    const { data: created, error: insErr } = await db
      .from('users')
      .insert({ name: data.name, email, phone: data.phone, status: 'pending' })
      .select('id')
      .single()
    if (insErr || !created) {
      return NextResponse.json(
        { error: 'Could not save your application. Please try again.' },
        { status: 500 }
      )
    }
    userId = created.id as string
  } else {
    const update: Record<string, string> = { name: data.name, phone: data.phone }
    if (existing.status === 'cancelled') update.status = 'pending'
    const { error: updErr } = await db.from('users').update(update).eq('id', existing.id)
    if (updErr) {
      return NextResponse.json(
        { error: 'Could not save your application. Please try again.' },
        { status: 500 }
      )
    }
    userId = existing.id as string
  }

  // 2. Insert the application snapshot.
  const { error: appErr } = await db.from('applications').insert({
    user_id: userId,
    goals: data.goals,
    equipment: data.equipment,
    health_limitations: data.healthLimitations || null,
    availability: data.availability,
    tier: data.tier,
    billing_cycle: data.billingCycle,
    referral: data.referral || null,
    status: 'pending',
  })

  if (appErr) {
    return NextResponse.json(
      { error: 'Could not save your application. Please try again.' },
      { status: 500 }
    )
  }

  // 3. Notify Coach Anthony. Best-effort: a mail hiccup must never fail the
  //    applicant's submission (it's already saved above).
  try {
    await sendMail({
      to: COACH_EMAIL,
      replyTo: data.email,
      subject: `New application: ${data.name} (${TIER_LABELS[data.tier] ?? data.tier})`,
      html: applicationNotificationHTML({
        name: data.name,
        email: data.email,
        phone: data.phone,
        tierLabel: TIER_LABELS[data.tier] ?? data.tier,
        billingCycle: data.billingCycle,
        goals: data.goals,
        equipment: data.equipment,
        availability: data.availability,
        healthLimitations: data.healthLimitations,
        referral: data.referral,
      }),
    })
  } catch (e) {
    console.error('[apply] notification email failed', e)
  }

  // 4. Blueprint is self-guided (no coaching), so it skips the manual approval
  //    queue: auto-accept the application and create an instant login with a
  //    temporary password. No expiring email links — they can log in immediately.
  //    Coaching tiers still wait for the trainer to approve them in the dashboard.
  //    Best-effort — a hiccup here must never fail the applicant's submission.
  if (data.tier === 'blueprint') {
    try {
      await db
        .from('applications')
        .update({ status: 'accepted', reviewed_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('status', 'pending')

      // Only create auth account if they don't already have one
      const { data: u } = await db.from('users').select('auth_id').eq('id', userId).maybeSingle()
      if (!u?.auth_id) {
        // Generate a temporary password
        const tempPassword = generateTempPassword()

        // Create auth account and confirm email immediately (no recovery link needed)
        const { data: authUser, error: authErr } = await db.auth.admin.createUser({
          email,
          password: tempPassword,
          email_confirm: true, // Confirm email immediately
        })

        if (!authErr && authUser?.user?.id) {
          // Link the auth account to the user
          await db.from('users').update({ auth_id: authUser.user.id }).eq('id', userId)

          // Send them their login credentials (no expiring link)
          await sendMail({
            to: email,
            subject: 'Welcome to AJM Fit – Access Your Studio',
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: linear-gradient(to right, #3b82f6, #2563eb); color: white; padding: 20px; border-radius: 8px 8px 0 0;">
                  <h1 style="margin: 0; font-size: 24px;">Welcome to AJM Fit</h1>
                </div>
                <div style="background: white; padding: 30px; border-radius: 0 0 8px 8px; border: 1px solid #e5e7eb;">
                  <p style="color: #333; font-size: 16px; line-height: 1.6; margin: 0 0 20px;">
                    Hi ${escapeHtml(data.name)},
                  </p>
                  <p style="color: #333; font-size: 16px; line-height: 1.6; margin: 0 0 20px;">
                    Your application is approved! You can now access The Blueprint and start training immediately.
                  </p>
                  <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
                    <p style="color: #666; font-size: 14px; margin: 0 0 10px;"><strong>Your Login Credentials:</strong></p>
                    <p style="color: #333; font-size: 14px; margin: 5px 0;"><strong>Email:</strong> ${escapeHtml(email)}</p>
                    <p style="color: #333; font-size: 14px; margin: 5px 0;"><strong>Password:</strong> <code style="background: white; padding: 4px 8px; border-radius: 4px;">${escapeHtml(tempPassword)}</code></p>
                  </div>
                  <div style="text-align: center; margin: 30px 0;">
                    <a href="https://ajmfit.com/members" style="background: #3b82f6; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
                      Log In Now
                    </a>
                  </div>
                  <p style="color: #666; font-size: 14px; line-height: 1.6; margin: 20px 0 0;">
                    <strong>Pro tip:</strong> Change your password to something personal in your account settings after you log in.
                  </p>
                </div>
                <div style="text-align: center; color: #999; font-size: 12px; padding: 20px; border-top: 1px solid #e5e7eb;">
                  <p>© 2026 AJM Fit. All rights reserved.</p>
                </div>
              </div>
            `,
            text: `Welcome to AJM Fit!\n\nYour application is approved! Log in with:\nEmail: ${email}\nPassword: ${tempPassword}\n\nChange your password after logging in.`,
          })
        }
      }
    } catch (e) {
      console.error('[apply] blueprint auto-approve failed', e)
    }
  }

  return NextResponse.json({ ok: true })
}
