/**
 * Read a JSON request body with an upper bound on its size.
 *
 * WHY. Six endpoints take a JSON body with no authentication at all --
 * /api/apply, /api/newsletter, /api/lookup-food, /api/lookup-barcode and the
 * two blueprint routes -- and every one of them called request.json() on
 * whatever arrived. Nothing in this codebase capped a request body anywhere.
 *
 * /api/apply is the sharp end. Its schema has `equipment: z.array(z.string())`
 * with a floor and no ceiling, and no string in it has a maximum either, and
 * the installed zod (3.25.76) carries GHSA-mrhx-c7xc-m3w5: memory exhaustion
 * while validating oversized constrained collections. The fix for that is zod
 * 4, a major upgrade on the form every one of the seventeen clients came
 * through, so it is Anthony's call and not something to slip into an audit.
 *
 * This is the other half, and it holds whatever version is installed: refuse
 * the payload before anything parses it.
 *
 * The apply route also rate-limits, but that runs AFTER the body is read --
 * it counts rows in `applications`, which needs the parsed email. So the
 * limiter never sees an oversized request. This runs first, before anything
 * is parsed.
 *
 * READ, NOT MEASURED AFTER THE FACT. The stream is consumed in chunks and
 * abandoned the moment it goes over, so an oversized body is never held in
 * memory in full. Checking request.text().length would mean buffering the
 * whole thing to find out it was too big, which is the problem rather than
 * the fix. content-length is checked first where it is given, but it is a
 * claim by the caller, so the running total is what actually decides.
 */
/** Generous for a form, small enough that nothing here can be a weapon. */
export const MAX_BODY_BYTES = 64 * 1024

/* No next/server import on purpose. A size cap is behaviour, and behaviour
   has to be exercised to be believed -- a verifier cannot import this file at
   all if it drags the framework in with it. So this answers with a status and
   a message, and each route turns that into its own response. */
export type JsonBody =
  | { ok: true; json: unknown }
  | { ok: false; status: 413 | 400; error: string }

const tooLarge = (): JsonBody => ({ ok: false, status: 413, error: 'That request was too large.' })
const badRequest = (error: string): JsonBody => ({ ok: false, status: 400, error })

export async function readJsonBody(request: Request, maxBytes: number = MAX_BODY_BYTES): Promise<JsonBody> {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    return tooLarge()
  }

  const body = request.body
  let text: string
  if (!body) {
    /* No stream to read, which a runtime is allowed to do. Fall back to text()
       and check the size afterwards -- content-length above has already
       turned away anything that admitted to being oversized. */
    try {
      text = await request.text()
    } catch {
      return badRequest('Could not read that request.')
    }
    if (text.length > maxBytes) return tooLarge()
  } else {
    const reader = body.getReader()
    const chunks: Uint8Array[] = []
    let received = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        received += value.byteLength
        if (received > maxBytes) {
          /* Stop pulling. Nothing past this point is read or kept. */
          await reader.cancel().catch(() => {})
          return tooLarge()
        }
        chunks.push(value)
      }
    } catch {
      return badRequest('Could not read that request.')
    }
    const joined = new Uint8Array(received)
    let at = 0
    for (const c of chunks) {
      joined.set(c, at)
      at += c.byteLength
    }
    text = new TextDecoder().decode(joined)
  }

  try {
    return { ok: true, json: JSON.parse(text) }
  } catch {
    return badRequest('That was not valid JSON.')
  }
}
