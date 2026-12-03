import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import { createClient } from '@/lib/supabase/server'
import { buildContext, CHAEDYN_SYSTEM_PROMPT } from '@/lib/chea'
import { clientAppMapPrompt } from '@/lib/app-map'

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
    const context = lastUserMessage ? buildContext(lastUserMessage.content) : ''

    const systemMessage = `${CHAEDYN_SYSTEM_PROMPT}

${
  isTrainer
    ? `You are also helping Coach Anthony (the admin) with client management and program design. Be more technical and detailed in your responses since you're talking to the coach.`
    : clientAppMapPrompt()
}

Reference material for this question, if any was found:

${context}`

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
