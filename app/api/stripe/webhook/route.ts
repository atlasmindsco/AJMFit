import { TIER_LABELS, type Tier } from '@/lib/stripe/catalog'
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { authCallbackUrl } from '@/lib/site-url'

export const runtime = 'nodejs'

/**
 * Stripe webhook. Verifies the signature, then mirrors subscription state into
 * the subscriptions table and flips users.status. Writes use the service-role
 * key (bypasses RLS).
 */
export async function POST(request: Request) {
  const body = await request.text()
  const sig = request.headers.get('stripe-signature')
  const whsec = process.env.STRIPE_WEBHOOK_SECRET
  if (!sig || !whsec) {
    return NextResponse.json({ error: 'Missing signature/secret' }, { status: 400 })
  }

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, whsec)
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any

  /**
   * Write down what became of a checkout session.
   *
   * WHY. public.checkout_attempts has recorded every click on a buy button
   * since 15 Nov 2026 and kept the session id so the outcome "could be joined
   * later". Nothing ever joined it. The only thing that could answer "did they
   * pay" was an ops script that asks Stripe about each session in turn, which
   * needs a live secret key -- so in practice the answer was unavailable, and
   * 17 clicks on The Momentum with no sale had no explanation attached.
   *
   * Stripe already sends both halves of the answer to this endpoint. Recording
   * them costs one write and takes the key out of the question entirely.
   *
   * Best-effort on purpose. Measurement must never be able to fail a webhook:
   * Stripe retries a non-2xx, and a retried checkout.session.completed would
   * re-run account creation and the invite email. An unrecorded outcome is a
   * gap in a report; a failed webhook is a customer who paid and got nothing.
   */
  async function recordOutcome(sessionId: string, outcome: 'paid' | 'expired') {
    try {
      await db
        .from('checkout_attempts')
        .update({ outcome, outcome_at: new Date().toISOString() })
        .eq('stripe_session_id', sessionId)
        /* Never overwrite a decided row. Stripe can deliver the same event
           more than once, and 'paid' must not be downgraded by a late or
           duplicated expiry. */
        .eq('outcome', 'open')
    } catch (e) {
      console.error('[stripe webhook] could not record checkout outcome', e)
    }
  }

  async function syncSubscription(sub: Stripe.Subscription) {
    const userId = sub.metadata?.user_id
    if (!userId) return

    const status = sub.status // trialing | active | past_due | canceled | unpaid | incomplete...

    // What we had before this event, so the coach is alerted on the transition
    // rather than on every webhook Stripe sends for the same state.
    const { data: prior } = await db
      .from('subscriptions')
      .select('status, cancel_at_period_end')
      .eq('stripe_subscription_id', sub.id)
      .maybeSingle()
    // In current Stripe API versions the period boundary lives on the subscription item.
    const item = sub.items?.data?.[0] as
      | { current_period_end?: number }
      | undefined
    const periodEnd = item?.current_period_end ?? null
    await db.from('subscriptions').upsert(
      {
        user_id: userId,
        stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
        stripe_subscription_id: sub.id,
        tier: sub.metadata?.tier ?? null,
        billing_cycle: sub.metadata?.billing_cycle ?? null,
        status,
        current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
        trial_end: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
        cancel_at_period_end: !!sub.cancel_at_period_end,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'stripe_subscription_id' }
    )

    // Map Stripe status → app user status.
    const userStatus =
      status === 'active' || status === 'trialing'
        ? 'active'
        : status === 'past_due' || status === 'unpaid'
          ? 'paused'
          : status === 'canceled'
            ? 'cancelled'
            : null
    if (userStatus) {
      await db.from('users').update({ status: userStatus }).eq('id', userId)
    }

    // Tell the coach when billing breaks or someone cancels. Nothing previously
    // surfaced either — a client could lapse and be locked out of the studio
    // without anyone knowing to reach out.
    const nowCancelling = !!sub.cancel_at_period_end && !prior?.cancel_at_period_end
    const broke = (status === 'past_due' || status === 'unpaid') && prior?.status !== status
    const ended = status === 'canceled' && prior?.status !== 'canceled'
    if (nowCancelling || broke || ended) {
      try {
        const { data: u } = await db.from('users').select('name, email').eq('id', userId).maybeSingle()
        const { data: cs } = await db.from('coach_settings').select('email').limit(1).maybeSingle()
        const who = `${u?.name ?? 'A client'} (${u?.email ?? 'unknown'})`
        const what = ended
          ? 'cancelled — their access has ended'
          : broke
            ? 'has a failed payment — they are paused and locked out until the card is fixed'
            : 'has set their plan to cancel at the end of the period'
        const { sendMail, escapeHtml } = await import('@/lib/email')
        await sendMail({
          to: (cs?.email as string) || 'anthony@ajmfit.com',
          replyTo: (u?.email as string) || undefined,
          subject: `Billing: ${u?.name ?? 'a client'} ${ended ? 'cancelled' : broke ? 'payment failed' : 'is cancelling'}`,
          text: `${who} ${what}.`,
          html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1B2D50">
            <p style="margin:0 0 10px"><strong>${escapeHtml(who)}</strong> ${what}.</p>
            <p style="color:#64748B;margin:0">Worth a message before they go quiet for good.</p>
          </div>`,
        })
      } catch (e) {
        console.error('[stripe webhook] billing alert failed', e)
      }
    }
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session
        /* Before the mode guard below, and before anything that can throw: a
           completed session is a completed session whatever was in it, and
           this is the only moment the fact is available. */
        await recordOutcome(session.id, 'paid')
        if (session.mode === 'subscription' && session.subscription) {
          const subId =
            typeof session.subscription === 'string'
              ? session.subscription
              : session.subscription.id
          const sub = await stripe.subscriptions.retrieve(subId)
          // Backfill user_id onto the subscription if missing.
          if (!sub.metadata?.user_id && session.client_reference_id) {
            await stripe.subscriptions.update(sub.id, {
              metadata: { ...sub.metadata, user_id: session.client_reference_id },
            })
            sub.metadata = { ...sub.metadata, user_id: session.client_reference_id }
          }

          // Blueprint direct checkout (guest, no application funnel): the buyer
          // has no account yet. Create/find the user from the checkout email,
          // record a placeholder accepted application (keeps tier resolution +
          // the coach dashboard coherent), send the set-password invite, and
          // backfill user_id so subscription events sync from here on.
          /* Any self-serve checkout, not just Blueprint.
             This used to test `flow === 'blueprint_direct'` and then write
             `tier: 'blueprint'` into the placeholder application, because
             Blueprint was the only plan that could reach it. Momentum can
             now, and a Momentum buyer recorded as a Blueprint client would
             be a paying customer the coach never sees on the right list and
             whose app never asks them to check in. The flow name carries the
             tier and so does the session metadata. */
          const directTier = (session.metadata?.tier as Tier | undefined) ?? 'blueprint'
          const isDirect = typeof session.metadata?.flow === 'string' && session.metadata.flow.endsWith('_direct')
          if (!sub.metadata?.user_id && isDirect) {
            const email = session.customer_details?.email?.toLowerCase()
            if (email) {
              const name =
                session.customer_details?.name?.trim() || email.split('@')[0]
              let { data: user } = await db
                .from('users')
                .select('id, auth_id')
                .eq('email', email)
                .maybeSingle()
              if (!user) {
                const { data: created } = await db
                  .from('users')
                  .insert({ name, email, status: 'pending' })
                  .select('id, auth_id')
                  .single()
                user = created
              }
              if (user) {
                await db
                  .from('users')
                  .update({
                    stripe_customer_id:
                      typeof session.customer === 'string' ? session.customer : session.customer?.id,
                  })
                  .eq('id', user.id)

                // Placeholder application so /luffy and tier fallbacks work.
                const { data: existingApp } = await db
                  .from('applications')
                  .select('id')
                  .eq('user_id', user.id)
                  .limit(1)
                  .maybeSingle()
                if (!existingApp) {
                  await db.from('applications').insert({
                    user_id: user.id,
                    goals: TIER_LABELS[directTier] + ' self-serve signup (direct checkout)',
                    equipment: [],
                    availability: 'Self-guided',
                    tier: directTier,
                    billing_cycle: 'monthly',
                    status: 'accepted',
                    reviewed_at: new Date().toISOString(),
                  })
                }

                // Set-password invite (only if they have no login yet).
                if (!user.auth_id) {
                  try {
                    // Configured address, not the request's Host. See
                    // lib/site-url.ts.
                    await db.auth.admin.inviteUserByEmail(email, {
                      redirectTo: authCallbackUrl(),
                    })
                  } catch (e) {
                    console.error('[stripe webhook] blueprint invite failed', e)
                  }
                }

                /* Did this person already have one?
                   The Blueprint checkout is a guest GET link with no signed-in
                   user and no check for an existing subscription, so clicking
                   it twice produces two Stripe customers and two live
                   subscriptions. Dana checked out three times across four
                   days — which is what somebody does when they are not sure
                   the first payment worked, and Blueprint signup is "pay,
                   then wait for an email to set a password".

                   This does NOT cancel or refund anything. Which subscription
                   should end, and whether anyone is owed money, is a decision
                   about somebody's money and belongs to the coach. It is
                   recorded loudly so the next one is caught in a day rather
                   than four months. */
                try {
                  const { data: already } = await db
                    .from('subscriptions')
                    .select('stripe_subscription_id, status')
                    .eq('user_id', user.id)
                  const live = (already ?? []).filter(
                    (r: { stripe_subscription_id: string | null; status: string | null }) =>
                      r.stripe_subscription_id &&
                      r.stripe_subscription_id !== sub.id &&
                      ['active', 'trialing', 'past_due', 'unpaid'].indexOf(String(r.status)) !== -1
                  )
                  if (live.length > 0) {
                    console.error(
                      `[stripe webhook] DUPLICATE SUBSCRIPTION: ${email} already has ${live.length} live (${live
                        .map((r: { stripe_subscription_id: string | null }) => r.stripe_subscription_id)
                        .join(', ')}) and just started ${sub.id}`
                    )
                    await db.from('ops_action_log').insert({
                      action: 'duplicate_subscription',
                      target: user.id,
                      summary: `${email} started ${sub.id} while already holding ${live.length}`,
                      detail: {
                        email,
                        existing: live.map((r: { stripe_subscription_id: string | null }) => r.stripe_subscription_id),
                        new: sub.id,
                      },
                      actor: 'stripe-webhook',
                    })
                  }
                } catch (e) {
                  // Never let the check break the signup it is watching.
                  console.error('[stripe webhook] duplicate check failed', e)
                }

                await stripe.subscriptions.update(sub.id, {
                  metadata: { ...sub.metadata, user_id: user.id },
                })
                sub.metadata = { ...sub.metadata, user_id: user.id }
              }
            }
          }

          await syncSubscription(sub)
        }
        break
      }
      /**
       * Nobody finished paying, and Stripe has closed the session.
       *
       * THIS IS THE EVENT THE ENDPOINT WAS NOT SUBSCRIBED TO, which is why
       * abandonment had never been measured: completion was heard and
       * everything else was silence. Stripe expires an unpaid Checkout Session
       * roughly 24 hours after it is created and sends this.
       *
       * scripts/create-webhook.mjs now asks for it, but the LIVE endpoint only
       * starts sending it once that script has been re-run against the live
       * account -- so until then this case never fires. The dashboard does not
       * wait for it: lib/checkout-funnel.ts treats a session still 'open' past
       * 24 hours as gone, which is the same answer read from the clock instead
       * of from Stripe. This case turns that inference into a fact.
       */
      case 'checkout.session.expired': {
        await recordOutcome((event.data.object as Stripe.Checkout.Session).id, 'expired')
        break
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        await syncSubscription(event.data.object as Stripe.Subscription)
        break
      }
      default:
        break
    }
  } catch (err) {
    console.error('[stripe webhook] handler error:', err)
    return NextResponse.json({ error: 'Handler error' }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}
