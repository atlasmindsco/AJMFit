/**
 * A food log that fails to save is kept, retried, and never becomes two.
 *
 * Built 24 December 2026. The workout screen has had a retry queue all along:
 * a failed set goes to localStorage, is retried on reconnect, and a pending
 * count is shown. The food screen, used by the same person on the same phone
 * in the same gym, swallowed the failure entirely until earlier today, when it
 * was at least made to say so. This is the rest of it.
 *
 * THE HARD PART IS NOT THE QUEUE, IT IS IDEMPOTENCY.
 *
 * A set upserts on (workout, exercise, set number, intensity). Those four ARE
 * the set, so replaying one that already landed overwrites it with itself.
 * Food has no such key. Eating two bananas is ordinary and two identical rows
 * are the correct record of it, so nothing in the payload can distinguish
 * "the write that failed" from "another banana".
 *
 * So the id is chosen on the phone before the first attempt, travels with the
 * queued payload, and addFoodLog upserts on it. The date travels for the same
 * reason in another dimension: a log made at 11pm on one bar and flushed at
 * 7am belongs to the night before, and this file has been bitten by a date
 * default once already.
 *
 * The checks below RUN the queue rather than reading it. A queue that is
 * grepped for the right words and never exercised is how you ship one that
 * drops the last item, or replays in the wrong order, or quietly loses
 * everything when storage is full.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}
const codeOnly = (src: string) =>
  src
    .replace(/\r\n/g, '\n')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

/* A localStorage the module can actually use. The queue is written to run in
   a browser; testing it anywhere else means providing one. */
const store = new Map<string, string>()
;(globalThis as unknown as { window: unknown }).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
}

const q = await import('@/lib/food-queue')

console.log('\nA food log that failed is kept, retried, and never doubled\n')

q.clearFoodQueue()
ok(q.pendingFoodCount() === 0, 'the queue starts empty (anti-vacuous)')

/* Holding one. */
const A = { id: 'id-a', userId: 'u', mealId: 'm', foodName: 'Banana', date: '2026-12-23' }
const B = { id: 'id-b', userId: 'u', mealId: 'm', foodName: 'Rice', date: '2026-12-23' }
q.enqueueFood('id-a', A)
q.enqueueFood('id-b', B)
ok(q.pendingFoodCount() === 2, 'two failures are both held', `${q.pendingFoodCount()}`)

/* Queueing the same entry again REPLACES it. A retry that fails again must
   not stack a second copy of the same banana. */
q.enqueueFood('id-a', { ...A, foodName: 'Banana (edited)' })
ok(q.pendingFoodCount() === 2, 'requeueing the same id replaces rather than stacks', `${q.pendingFoodCount()}`)

/* The payload keeps the date it was EATEN. This is the 11pm/7am bug. */
const held = q.pendingFoods().find((r) => r.id === 'id-a')
ok(
  (held?.payload as { date?: string } | undefined)?.date === '2026-12-23',
  'the queued entry keeps its original date, not the retry date',
  String((held?.payload as { date?: string } | undefined)?.date),
)

/* A flush on a connection that is STILL down must keep everything. */
const dead = await q.flushFoodQueue(async () => {
  throw new Error('still offline')
})
ok(dead.sent === 0 && dead.remaining === 2, 'a flush that cannot connect loses nothing', `sent ${dead.sent}, left ${dead.remaining}`)

/* A flush that fails PART WAY keeps the rest, and keeps them in order. */
let calls = 0
const partial = await q.flushFoodQueue(async () => {
  calls++
  if (calls > 1) throw new Error('dropped again')
  return null
})
ok(partial.sent === 1 && partial.remaining === 1, 'a flush that dies part way keeps the rest', `sent ${partial.sent}, left ${partial.remaining}`)
ok(partial.sentIds[0] === 'id-a', 'and sends oldest first', partial.sentIds.join(','))
ok(q.pendingFoods()[0]?.id === 'id-b', 'the one left is the one that was not sent')

/* A flush that works clears it. */
const sentPayloads: unknown[] = []
const good = await q.flushFoodQueue(async (p) => {
  sentPayloads.push(p)
  return null
})
ok(good.sent === 1 && good.remaining === 0, 'a flush that connects empties the queue')
ok(q.pendingFoodCount() === 0, 'and nothing is left behind')
ok(
  (sentPayloads[0] as { id?: string })?.id === 'id-b',
  'the id travels with the payload — this is what makes the replay safe',
)

/* Deleting something still waiting must take it OUT, or the next flush
   uploads a row the client already deleted. */
q.enqueueFood('id-c', { id: 'id-c' })
ok(q.pendingFoodCount() === 1, 'something is queued to delete (anti-vacuous)')
q.dropPendingFood('id-c')
ok(q.pendingFoodCount() === 0, 'deleting a queued food removes it from the queue')

/* An unreadable queue is an empty one, never a crash. */
store.set('ajmfit_pending_foods', '{not json at all')
ok(q.pendingFoodCount() === 0, 'corrupt storage reads as empty rather than throwing')
q.clearFoodQueue()

/* --- and the wiring, because a perfect queue nobody calls is the bug --- */
console.log('')
const nutrition = codeOnly(readFileSync('lib/nutrition.ts', 'utf8'))
ok(/\.upsert\(\{\s*\n?\s*id: input\.id \?\? newFoodLogId\(\)/.test(nutrition) || /id: input\.id \?\? newFoodLogId\(\)/.test(nutrition), 'every food write carries an id we chose')
ok(/onConflict: 'id'/.test(nutrition), 'and upserts on it, so a replay lands on the same row')
ok(/date: input\.date \?\? localDate\(\)/.test(nutrition), 'and keeps the date it was given')
ok(/export async function addFoodLogSafely/.test(nutrition), 'there is one safe way to log food')
ok(/enqueueFood\(id, full\)/.test(nutrition), 'which queues the write when it fails')

/* No screen may write food the unsafe way. */
for (const f of ['app/studio/nutrition/page.tsx', 'components/studio/FoodSearchSheet.tsx']) {
  const src = codeOnly(readFileSync(f, 'utf8'))
  ok(/addFoodLogSafely\(/.test(src), `${f.split('/').pop()} uses the safe write`)
  ok(
    !/\baddFoodLog\(/.test(src.replace(/addFoodLogSafely/g, '')),
    `${f.split('/').pop()} never calls the raw insert directly`,
  )
}

/* The screen must say what is waiting, and the flush must be hooked to the
   connection coming back. */
const page = codeOnly(readFileSync('app/studio/nutrition/page.tsx', 'utf8'))
ok(/pendingCount > 0 &&/.test(page), 'the screen says how many are waiting')
ok(/addEventListener\('online'/.test(page), 'and retries when the connection returns')
ok(/queuedIds\.has\(item\.id\)/.test(page), 'and marks WHICH rows are waiting, not just how many')
ok(/dropPendingFood\(id\)/.test(page), 'deleting a waiting row takes it out of the queue')

console.log(failed === 0 ? `\nAll checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
