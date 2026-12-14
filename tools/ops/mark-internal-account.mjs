/**
 * Mark an account as internal — staff, developer or demo — so the coaching
 * reports stop treating it as a customer.
 *
 *   node tools/ops/mark-internal-account.mjs --email=someone@example.com
 *   node tools/ops/mark-internal-account.mjs --email=someone@example.com --confirm
 *   ... --undo                 put it back to being counted as a client
 *   node tools/ops/mark-internal-account.mjs --list
 *
 * WHY THIS IS A SCRIPT AND NOT A SCREEN. It should be used about twice, ever.
 * A settings toggle for it would be a permanent piece of interface for a
 * decision taken once, and the wrong person flipping it would quietly delete a
 * paying client from every report the coach reads.
 *
 * WHY THE EMAIL IS AN ARGUMENT AND NOT A LIST IN HERE. This repository is
 * public, and nine client names and six real email addresses were readable in
 * it until 10 Dec 2026. Hard-coding whose account is internal would put more
 * of them back, permanently and in the history. Nothing identifying anybody
 * belongs in this file.
 *
 * WHAT IT AFFECTS. The daily digest's never-trained and gone-quiet lists.
 * Nothing else reads the flag yet; the client's own account, their data, their
 * subscription and their access are all untouched. This cannot cancel
 * anything, cannot change billing, and is reversible with --undo.
 *
 * Dry run unless --confirm.
 */
import { supa, parseArgs, requireConfirm, logAction, fail } from './_lib.mjs'

const args = parseArgs()
const sb = supa()

if (args.list) {
  const { data, error } = await sb
    .from('users')
    .select('name, email, status, is_internal')
    .eq('is_internal', true)
  if (error) fail(error.message)
  console.log(`\n${data.length} account${data.length === 1 ? '' : 's'} marked internal:\n`)
  for (const u of data) console.log(`  ${u.email}  (${u.name}, ${u.status})`)
  console.log('')
  process.exit(0)
}

const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : ''
if (!email) {
  fail(
    'Pass --email=<the account>. Use --list to see what is already marked.\n' +
      '  Nothing is flagged by default, and nothing here guesses.'
  )
}

const { data: user, error } = await sb
  .from('users')
  .select('id, name, email, status, is_internal')
  .eq('email', email)
  .maybeSingle()
if (error) fail(error.message)
if (!user) fail(`No account with that email address.`)

const target = !args.undo
console.log(`\n${user.name} <${user.email}> — status ${user.status}`)
console.log(`  internal: ${user.is_internal} → ${target}`)
if (user.is_internal === target) {
  console.log('\nAlready set that way. Nothing to do.\n')
  process.exit(0)
}
console.log(
  target
    ? '\n  They will stop appearing in the coach digest as a client.\n  Their account, data, access and billing are untouched.'
    : '\n  They will be counted as a client again.'
)

requireConfirm(args, `set users.is_internal = ${target} for this one account`)

const { error: e } = await sb.from('users').update({ is_internal: target }).eq('id', user.id)
if (e) fail(e.message)
console.log(`\n✓ Done.\n`)

await logAction({
  action: target ? 'mark_internal_account' : 'unmark_internal_account',
  target: `users/${user.id}`,
  /* The action log is append-only and this repository is public, so the
     summary says what changed without naming who. The id is enough to find
     the row, and the row is where the name belongs. */
  summary: `Set is_internal = ${target} on one account`,
  detail: { status: user.status },
})
