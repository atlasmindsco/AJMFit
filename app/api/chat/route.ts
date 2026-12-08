import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildContext } from '@/lib/chea'
import { clientAppMapPrompt } from '@/lib/app-map'
import { buildSystemMessage } from '@/lib/assistant-prompt'
import { renderEvidence } from '@/lib/assistant-evidence'
import {
  buildClientFacts,
  findIdentifiers,
  gatherClientFacts,
  renderClientFacts,
} from '@/lib/assistant-context'
import { localDate } from '@/lib/dates'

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

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // The session decides this, not the caller.
    const role = (user.app_metadata as { role?: string } | undefined)?.role
    const isTrainer = role === 'trainer'

    const { messages } = await req.json()

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Messages array required' }, { status: 400 })
    }

    // Get the latest user message for context retrieval
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')
    const question = lastUserMessage?.content ?? ''
    const context = question ? buildContext(question) : ''
    const evidence = question ? renderEvidence(question) : ''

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
    if (!isTrainer) {
      try {
        const admin = createAdminClient() as any
        const { data: row } = await admin
          .from('users')
          .select('id')
          .eq('auth_id', user.id)
          .maybeSingle()
        if (row?.id) {
          const raw = await gatherClientFacts(admin, row.id, localDate())
          const rendered = renderClientFacts(buildClientFacts(raw))
          // The privacy floor, checked rather than trusted. Nothing here
          // should ever contain an email, a uuid or a phone number; if it
          // does, something upstream started pasting rows in whole, and the
          // right response is to send no data at all and shout in the log.
          const leaks = findIdentifiers(rendered)
          if (leaks.length) {
            console.error('[chat] context withheld, identifiers present:', leaks.join(', '))
          } else {
            clientFacts = rendered
          }
        }
      } catch (e) {
        console.error('[chat] could not gather client context', e)
      }
    }

    const systemMessage = buildSystemMessage({
      isTrainer,
      appMap: isTrainer ? '' : clientAppMapPrompt(),
      clientFacts,
      evidence,
      referenceMaterial: context,
    })

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemMessage },
        ...messages.slice(-10), // Last 10 messages for context
      ],
      max_tokens: 400,
      temperature: 0.7,
      stream: true,
    })

    // Stream the response
    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      async start(controller) {
        for await (const chunk of response) {
          const content = chunk.choices[0]?.delta?.content || ''
          if (content) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content })}\n\n`))
          }
        }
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
