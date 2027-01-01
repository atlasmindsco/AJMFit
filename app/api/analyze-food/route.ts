import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { analyzeFood } from '@/lib/food-recognition'

export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST(req: Request) {
  // Signed-in members only: every photo is a paid OpenAI call. Asked before the
  // upload is read, so a stranger cannot make us take in 10 MB either.
  // tools/verify-paid-lookups.ts calls this route as a stranger.
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Please sign in again to look up food.' }, { status: 401 })
  }

  try {
    const formData = await req.formData()
    const file = formData.get('image')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No image uploaded' }, { status: 400 })
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: 'Image too large (max 10MB)' }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const base64 = buffer.toString('base64')
    const mimeType = file.type || 'image/jpeg'

    const result = await analyzeFood(base64, mimeType)
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Analysis failed'
    console.error('[analyze-food] Error:', err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
