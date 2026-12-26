import { NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/request-body'
import { lookupTypedFood } from '@/lib/food-recognition'

export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST(req: Request) {
  const read = await readJsonBody(req)
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status })
  try {
    const body = (read.json ?? {}) as { query?: unknown }
    const query = typeof body.query === 'string' ? body.query.trim() : ''
    if (!query || query.length < 2) {
      return NextResponse.json({ error: 'Query too short' }, { status: 400 })
    }
    if (query.length > 200) {
      return NextResponse.json({ error: 'Query too long' }, { status: 400 })
    }
    const result = await lookupTypedFood(query)
    return NextResponse.json(result)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lookup failed'
    console.error('[lookup-food] Error:', err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
