import { NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/request-body'
import { lookupBarcode, BarcodeNotFoundError, BarcodeNoNutritionError } from '@/lib/food-recognition'
import { isPlausibleBarcode } from '@/lib/barcode'

export const runtime = 'nodejs'
export const maxDuration = 15

export async function POST(req: Request) {
  const read = await readJsonBody(req)
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: read.status })
  try {
    const body = (read.json ?? {}) as { barcode?: unknown }
    const barcode = typeof body.barcode === 'string' ? body.barcode.trim() : ''
    if (!barcode || !/^\d{6,14}$/.test(barcode)) {
      return NextResponse.json({ error: 'Invalid barcode' }, { status: 400 })
    }
    // The scanner already checks this, but a typed or replayed code does not
    // come through the scanner. A barcode that fails its own check digit is a
    // misread, and looking it up would answer for some other product -- which
    // is worse than saying so, because the wrong macros look like right ones.
    if (!isPlausibleBarcode(barcode)) {
      return NextResponse.json(
        { error: "That barcode didn't scan cleanly. Try again." },
        { status: 400 }
      )
    }
    const result = await lookupBarcode(barcode)
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof BarcodeNotFoundError) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }
    // 422: we know what they scanned, we just have no macros for it. The name
    // goes back so the form can be prefilled and only the numbers typed.
    if (err instanceof BarcodeNoNutritionError) {
      return NextResponse.json(
        { error: 'No nutrition data', foodName: err.foodName },
        { status: 422 }
      )
    }
    const message = err instanceof Error ? err.message : 'Barcode lookup failed'
    console.error('[lookup-barcode] Error:', err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
