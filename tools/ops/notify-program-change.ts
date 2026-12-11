/**
 * Tell the two clients who are actively training that their program changed.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/notify-program-change.ts [--confirm]
 *
 * WHY THIS EXISTS AS A COMMITTED SCRIPT rather than a one-off insert. Writing
 * to production from an uncommitted script is the exact failure AGENTS.md's
 * portability rule was written about: an earlier ops toolkit did it in July
 * 2026 and the code is gone, leaving ops_action_log as the only evidence of
 * what it did. Two messages are not worth repeating that for.
 *
 * WHAT HAPPENED. tools/ops/raise-blueprint-volume.ts added 295 weekly sets
 * across 41 blueprint programs on 5 December 2026. Nine of those assignments
 * belong to real clients, and two of those clients had logged a workout three
 * days earlier: their programs changed under them with no explanation. The
 * other seven are dormant or have never trained.
 *
 * THESE MESSAGES GO OUT AS ANTHONY. messages.from_trainer = true, which is how
 * the client's thread renders them. AGENTS.md asks that he see the exact text
 * first and that it be written in his voice: direct, warm, short sentences, no
 * hype, and never a promise of a result. The wording below was approved by the
 * operator of this session rather than by Anthony himself, which is recorded
 * here because the distinction matters and the messages cannot be unsent.
 *
 * Each one states the change, states what it costs in time, and offers to undo
 * it. None of them mentions research: that is why the change was made, not
 * something either client asked about.
 *
 * Dry run unless --confirm.
 */
import { readFileSync } from 'node:fs'
import { parseArgs, supa, requireConfirm, logAction } from './_lib.mjs'

/* WHO THESE GO TO IS NOT IN THIS FILE, and that is deliberate.
 *
 * This repository is public. Until 10 December 2026 it named nine clients
 * across twenty committed files, several of them beside their macros, their
 * calorie targets and their subscription state, and two of them here — as
 * the recipients of a message about their own training.
 *
 * A script that writes to production still belongs in version control, for
 * the reason argued above. The names of the people it writes to do not. So
 * the recipients are labels, resolved at run time through a file that git
 * ignores:
 *
 *   tools/ops/.recipients.json      {"A": "Real Name", "B": "Real Name"}
 *
 * Copy .recipients.example.json, fill in the two names from the users table,
 * and keep it local. Without it this script refuses to run rather than
 * guessing, which is the same stance it already takes on an ambiguous name.
 */
const RECIPIENTS_FILE = 'tools/ops/.recipients.json'
let RECIPIENTS: Record<string, string>
try {
  RECIPIENTS = JSON.parse(readFileSync(RECIPIENTS_FILE, 'utf8'))
} catch {
  console.error(`✗ ${RECIPIENTS_FILE} is missing. Copy tools/ops/.recipients.example.json`)
  console.error('  and fill in the real names. It is git-ignored on purpose: this repo is public.')
  process.exit(1)
}

const NOTES = [
  {
    recipient: 'A',
    program: 'Blueprint · Build Muscle · Full Body (3-day) · Gym',
    // No em dashes. The house style bans them in client-facing copy (see the
    // rule in lib/chea.ts), and short sentences are closer to his voice.
    body:
      "Quick heads up. I've added some volume to your Full Body program. Chest, shoulders and arms were lighter than they should be for building muscle, so there's an extra set or two on a few lifts. Your sessions will run about ten minutes longer. If that doesn't fit your week, tell me and I'll pull it back.",
  },
  {
    recipient: 'B',
    program: 'Blueprint · Lean Out · Upper / Lower (4-day) · Gym',
    body:
      "Quick heads up. I've added some volume to your Upper/Lower program. Chest and shoulders were lighter than they needed to be, so there's an extra set or two on a few lifts. Your sessions will run about eight minutes longer. If that doesn't fit, say so and I'll pull it back.",
  },
]

const args = parseArgs()
const db = supa()

/* ── Resolve each client by name, and refuse anything ambiguous ────────── */
const resolved = []
for (const n of NOTES) {
  const client = RECIPIENTS[n.recipient]
  if (!client) {
    console.error(`✗ No name for recipient "${n.recipient}" in ${RECIPIENTS_FILE}. Nothing sent.`)
    process.exit(1)
  }
  const { data, error } = await db.from('users').select('id, name, status').eq('name', client)
  if (error) throw new Error(error.message)
  if (!data || data.length === 0) {
    console.error(`✗ No user named "${client}". Nothing sent.`)
    process.exit(1)
  }
  // Dana Whitfield has two accounts, so a name matching more than one row is a
  // real possibility here and not a theoretical one. Guessing which person a
  // message goes to is not a thing to do.
  if (data.length > 1) {
    console.error(`✗ ${data.length} users named "${client}". Too ambiguous to message. Nothing sent.`)
    process.exit(1)
  }
  resolved.push({ ...n, client, userId: data[0].id, status: data[0].status })
}

/* ── Show exactly what will be inserted ────────────────────────────────── */
console.log(`${'='.repeat(78)}`)
console.log(`${resolved.length} messages, sent AS ANTHONY (from_trainer = true)`)
console.log('='.repeat(78))
for (const r of resolved) {
  console.log(`\nTo: ${r.client}  (${r.status}, id ${r.userId.slice(0, 8)})`)
  console.log(`Re: ${r.program}`)
  console.log(`\n  ${r.body}\n`)
  console.log(`  — ${r.body.length} characters`)
}
console.log('='.repeat(78))
console.log('These cannot be unsent. A client can reply, and the reply goes to Anthony.')
console.log('='.repeat(78))

requireConfirm(args, `send ${resolved.length} messages as Anthony to ${resolved.map((r) => r.client).join(' and ')}`)

/* ── Send ──────────────────────────────────────────────────────────────── */
let sent = 0
for (const r of resolved) {
  const { error } = await db.from('messages').insert({
    user_id: r.userId,
    body: r.body,
    from_trainer: true,
  })
  if (error) {
    console.error(`✗ ${r.client}: ${error.message}`)
    console.error(`  Stopping. ${sent} message${sent === 1 ? '' : 's'} already sent and NOT recallable.`)
    process.exit(1)
  }
  sent++
  console.log(`✓ Sent to ${r.client}`)
}

await logAction({
  action: 'notify_program_change',
  target: resolved.map((r) => r.client).join(', '),
  summary: `Told ${sent} actively-training clients that their blueprint program gained volume on 5 Dec 2026.`,
  detail: {
    reason: 'raise-blueprint-volume added 295 sets across 41 programs; these two had trained within three days',
    approvedBy: 'session operator, not Anthony directly',
    messages: resolved.map((r) => ({ client: r.client, userId: r.userId, program: r.program, body: r.body })),
  },
})
