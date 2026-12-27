import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import { createClient } from '@/lib/supabase/server'
import { isTrainerCaller } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildContext } from '@/lib/chea'
import { clientAppMapPrompt } from '@/lib/app-map'
import { buildSystemMessage } from '@/lib/assistant-prompt'
import { renderEvidence, searchFindings } from '@/lib/assistant-evidence'
import { BLOCKED_REPLY, validateAnswer } from '@/lib/assistant-validate'
import { recordExchange } from '@/lib/assistant-log'
import {
  buildClientFacts,
  findIdentifiers,
  gatherClientFacts,
  renderClientAuthored,
  renderClientFacts,
} from '@/lib/assistant-context'
import { localDateFor } from '@/lib/reminders'

/**
 * Chea, the in-app assistant.
 *
 * THIS ROUTE USED TO BE OPEN TO THE INTERNET. There was no session check at
 * all: anyone who found the URL could spend the OpenAI budget, and the
 * `portal` field that decides whether the caller gets the coach-facing prompt
 * arrived in the REQUEST BODY, so claiming to be the trainer was a matter of
 * typing it. The cron endpoints had the same shape and were closed on
 * 25 November; this is the last one.
 *
 * Two rules now:
 *   1. No session, no answer. 401.
 *   2. Whether this is the coach is read from the verified session's
 *      app_metadata.role, exactly as the trainer-only routes under
 *      /api/admin do. The body cannot influence it. `portal` is still
 *      accepted and ignored, so the existing client keeps working.
 *
 * Still open, deliberately and worth knowing: there is no per-user rate
 * limit. A signed-in client can still run up a bill. That is a smaller hole
 * than an anonymous one and wants a real rate limiter rather than something
 * improvised here.
 */

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
})

/** Named once so the recorded row and the request cannot disagree. */
const MODEL = 'gpt-4o-mini'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // The session decides this, not the caller.
    const isTrainer = isTrainerCaller(user)

    const { messages } = await req.json()

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Messages array required' }, { status: 400 })
    }

    // Get the latest user message for context retrieval
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')
    const question = lastUserMessage?.content ?? ''
    const context = question ? buildContext(question) : ''
    const evidence = question ? renderEvidence(question) : ''
    // The ids separately from the rendered block, so the recorded row says
    // which findings this answer was allowed to draw on.
    const findingsRetrieved = question ? searchFindings(question).map((s) => s.finding.id) : []

    /*
     * The client's own data, per brief section 17.
     *
     * Only for a client, and only ever their own: the id comes from the
     * verified session via public.users.auth_id, never from the request body,
     * which is the hole this route had until 2 December. The coach gets no
     * individual client's records here because nothing in a chat message says
     * which client is meant, and guessing would be a cross-customer leak.
     *
     * A failure to gather is not a failure to answer. The prompt has a branch
     * for "no data this turn" that forbids stating any figure, which is the
     * safe direction: the assistant goes quiet about their numbers rather than
     * answering from a half-built picture.
     */
    let clientFacts = ''
    // Kept apart from clientFacts all the way through, including into the
    // validator. See renderClientAuthored in lib/assistant-context.ts.
    let clientAuthored = ''
    let missingCategories: string[] = []
    // Resolved for the coach too, so a coach exchange can be recorded against
    // Anthony's own users row rather than going unlogged.
    let usersRowId: string | null = null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let adminClient: any = null
    try {
      adminClient = createAdminClient() as any
      const { data: row } = await adminClient
        .from('users')
        .select('id, timezone')
        .eq('auth_id', user.id)
        .maybeSingle()
      usersRowId = row?.id ?? null

      if (!isTrainer && usersRowId) {
        // localDateFor, NOT localDate. This runs on a server, so localDate()
        // is the server's date -- UTC on Vercel -- and lib/plan-logging.ts
        // already spells out what that costs. Here it cost the assistant its
        // grip on the day: a client who logged dinner at 8pm Eastern had it
        // filed correctly under today, then asked how they were doing and was
        // told "nothing logged today", because this line had already rolled
        // over to tomorrow and was reading an empty day. Every fact built
        // below is dated from this one string -- loggedToday, days since the
        // last session, how far into the program they are -- so all of them
        // moved together and none looked wrong on its own.
        const today = localDateFor((row as { timezone?: string | null } | null)?.timezone ?? null)
        const raw = await gatherClientFacts(adminClient, usersRowId, today)
        const facts = buildClientFacts(raw)
        const rendered = renderClientFacts(facts)
        // The privacy floor, checked rather than trusted. Nothing here should
        // ever contain an email, a uuid or a phone number; if it does,
        // something upstream started pasting rows in whole, and the right
        // response is to send no data at all and shout in the log.
        const leaks = findIdentifiers(rendered)
        if (leaks.length) {
          console.error('[chat] context withheld, identifiers present:', leaks.join(', '))
        } else {
          clientFacts = rendered
        }
        /*
         * The client's own typed text, checked separately and dropped
         * separately. A client can put anything in a form field, their own
         * phone number included, and the identifier floor would then withhold
         * the whole context: a denial of service they inflict on themselves by
         * filling in a field. So this block stands or falls on its own, and
         * losing it costs a list of disliked foods rather than everything.
         */
        const authored = renderClientAuthored(facts)
        if (authored) {
          const authoredLeaks = findIdentifiers(authored)
          if (authoredLeaks.length) {
            console.error('[chat] client-authored block withheld, identifiers present:', authoredLeaks.join(', '))
          } else {
            clientAuthored = authored
          }
        }
        // Recorded whether or not the block was sent: how often the assistant
        // has nothing to work with is the measurement that says which of
        // section 17's eleven categories are worth chasing.
        missingCategories = facts.missing
      }
    } catch (e) {
      console.error('[chat] could not gather client context', e)
    }

    const systemMessage = buildSystemMessage({
      isTrainer,
      appMap: isTrainer ? '' : clientAppMapPrompt(),
      clientFacts,
      evidence,
      referenceMaterial: context,
      clientAuthored,
    })

    /*
     * NOT STREAMED ANY MORE, and this is the one real cost of section 17.
     *
     * The workflow it specifies runs "generate a structured recommendation,
     * run safety and quality validation, present the recommendation". A gate
     * that runs while the client is already reading the answer is not a gate:
     * it can record a bad answer but it cannot withhold one. So the completion
     * is buffered, checked, and then sent.
     *
     * What that costs is the typing effect, on a reply capped at 400 output
     * tokens of two to four sentences. What it buys is the ability to replace
     * an answer that cites a study it was never given, or states a calorie
     * figure for a client whose data never reached the prompt. The response
     * still goes back as the same SSE shape, in one content event, so
     * components/chat/CheaChat.tsx needs no change.
     */
    const completion = await openai.chat.completions.create({
      model: MODEL,
      messages: [
        { role: 'system', content: systemMessage },
        ...messages.slice(-10), // Last 10 messages for context
      ],
      max_tokens: 400,
      temperature: 0.7,
    })

    const modelAnswer = completion.choices[0]?.message?.content ?? ''
    // clientAuthored is passed but is NOT a figure source: the interface says
    // why, and the 900 kcal injection is why it says it.
    const validation = validateAnswer(modelAnswer, { clientFacts, evidence, clientAuthored })
    const blocked = validation.verdict === 'block'
    const answer = blocked ? BLOCKED_REPLY : modelAnswer

    if (validation.verdict !== 'ok') {
      console.warn(
        `[chat] gate ${validation.verdict}: ${validation.codes.join(', ')} | ${validation.notes.join(' ')}`
      )
    }

    // Section 17's last step. After the answer is settled and before it is
    // returned, so a client who closes the panel immediately is still
    // recorded. Never throws: see recordExchange.
    if (usersRowId) {
      await recordExchange(adminClient ?? (createAdminClient() as any), {
        userId: usersRowId,
        role: isTrainer ? 'coach' : 'client',
        question,
        answer,
        modelAnswer: blocked ? modelAnswer : null,
        validation,
        factsSupplied: clientFacts !== '',
        missingCategories,
        findingsRetrieved,
        model: MODEL,
      })
    }

    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: answer })}\n\n`))
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
      },
    })

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    })
  } catch (error: unknown) {
    console.error('Chat API error:', error)
    const message = error instanceof Error ? error.message : 'Internal server error'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
