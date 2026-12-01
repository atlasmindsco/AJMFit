import {
  dueReminder,
  daysBetween,
  mondayOf,
  localDateFor,
  localHourFor,
  DEFAULT_PREFS,
  type ClientSnapshot,
} from '../lib/reminders.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const g = (label: string, ok: boolean, detail = '') => {
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 54), detail)
}

const client = (over: Partial<ClientSnapshot> = {}): ClientSnapshot => ({
  userId: 'u1',
  coached: false,
  lastWorkoutDate: '2026-10-01',
  signedUpAt: '2026-01-01T00:00:00Z',
  checkInWeeks: [],
  trainingDays: null,
  hasProgram: true,
  prefs: { ...DEFAULT_PREFS },
  ...over,
})

console.log('THE QUIET LADDER\n')
{
  // Last workout 1 Oct 2026 (a Thursday).
  //
  // A rung stays REACHED rather than firing on one exact day. Days 5 and 6
  // still return quiet_4d, and the send is stopped by the unique index on
  // (user_id, kind, occurrence_key) rather than by this function going quiet —
  // because a rung that exists for one day only is a rung a missed cron run
  // skips for good.
  const rungs: Array<[string, number, string | null]> = [
    ['2026-10-01', 0, null],
    ['2026-10-02', 1, null],
    ['2026-10-03', 2, null],
    ['2026-10-04', 3, null],
    ['2026-10-05', 4, 'quiet_4d'],
    ['2026-10-06', 5, 'quiet_4d'],
    ['2026-10-07', 6, 'quiet_4d'],
    ['2026-10-08', 7, 'quiet_7d'],
    ['2026-10-09', 8, 'quiet_7d'],
    ['2026-10-11', 10, null],
    ['2026-10-21', 20, null],
  ]
  for (const [today, days, want] of rungs) {
    const r = dueReminder(client(), today)
    const got = r?.kind ?? null
    const ok = got === want
    if (!ok) fail++
    console.log(W(ok ? '  ok' : '  FAIL', 7), W(`day ${days}`, 10), W(got ?? 'silence', 14), ok ? '' : `expected ${want ?? 'silence'}`)
  }
}

console.log('\nIT STOPS, AND THAT IS THE POINT\n')
{
  g('day 10 is silent (the coach has it)', dueReminder(client(), '2026-10-11') === null)
  g('day 30 is silent', dueReminder(client(), '2026-10-31') === null)
  g('day 100 is silent', dueReminder(client({ lastWorkoutDate: '2026-06-01' }), '2026-09-09') === null)
}

console.log('\nONE SEND PER SPELL, NOT ONE PER DAY\n')
{
  // The occurrence key is the last workout date, so the database can refuse a
  // repeat. Without it the day-4 nudge fires every day from day four onward.
  const a = dueReminder(client({ lastWorkoutDate: '2026-10-01' }), '2026-10-05')
  g('keyed by the last workout', a?.occurrenceKey === '2026-10-01', a?.occurrenceKey ?? '')

  // Trained again, then went quiet again: a NEW spell, a new key, so the
  // client correctly gets another nudge.
  const b = dueReminder(client({ lastWorkoutDate: '2026-10-20' }), '2026-10-24')
  g('a later spell gets its own key', b?.occurrenceKey === '2026-10-20', b?.occurrenceKey ?? '')
  g('and the two keys differ', a?.occurrenceKey !== b?.occurrenceKey)
}

console.log('\nTHE CLIENT WHO NEVER STARTED\n')
{
  // This section used to assert the opposite. It read "never trained -> no
  // automated nudge", on the reasoning that there is no last session to refer
  // to and the coach is told on day 3 anyway.
  //
  // The live data says that reasoning was wrong. Ten of eighteen accounts have
  // never logged a single set, all ten received no app message of any kind,
  // and six had never heard from the coach either — three of those six had
  // been paying for more than two months. A test asserting silence was
  // protecting the bug.
  //
  // Signed up 1 Oct 2026, never trained.
  const never = (over: Partial<ClientSnapshot> = {}) =>
    client({ lastWorkoutDate: null, signedUpAt: '2026-10-01T00:00:00Z', ...over })

  const startRungs: Array<[string, number, string | null]> = [
    ['2026-10-01', 0, null],
    ['2026-10-02', 1, null],
    ['2026-10-03', 2, 'get_started'],
    ['2026-10-04', 3, 'get_started'],
    ['2026-10-06', 5, 'get_started'],
    ['2026-10-07', 6, 'still_not_started'],
    ['2026-10-09', 8, 'still_not_started'],
    ['2026-10-12', 11, 'still_not_started'],
    ['2026-10-13', 12, null],
    ['2026-10-20', 19, null],
    ['2026-11-30', 60, null],
  ]
  for (const [today, days, want] of startRungs) {
    const r = dueReminder(never(), today)
    const got = r?.kind ?? null
    const ok = got === want
    if (!ok) fail++
    console.log(W(ok ? '  ok' : '  FAIL', 7), W(`day ${days}`, 10), W(got ?? 'silence', 20), ok ? '' : `expected ${want ?? 'silence'}`)
  }

  // Two messages in total, and then it stops. The brief asked for helpful
  // reminders; a third would be chasing.
  const kinds = new Set(
    startRungs.map(([today]) => dueReminder(never(), today)?.kind).filter(Boolean)
  )
  g('two messages, ever', kinds.size === 2, Array.from(kinds).join(', '))

  // Keyed by the signup date, which never changes, so each rung claims once
  // in notifications_sent and a second run the same day finds it taken.
  const r2 = dueReminder(never(), '2026-10-03')
  const r6 = dueReminder(never(), '2026-10-07')
  g('keyed by the signup date', r2?.occurrenceKey === '2026-10-01', r2?.occurrenceKey ?? '')
  g('both rungs share the key', r6?.occurrenceKey === r2?.occurrenceKey, 'the kind is what differs')
  g('and the days are counted from signup', r6?.daysQuiet === 6, String(r6?.daysQuiet))

  // It must never reach somebody who HAS trained — that is the quiet ladder's
  // job, and the two overlapping would double up on the same person.
  const trained = client({ lastWorkoutDate: '2026-10-02', signedUpAt: '2026-10-01T00:00:00Z' })
  const anyStart = ['2026-10-03', '2026-10-04', '2026-10-07', '2026-10-09'].some((d) => {
    const k = dueReminder(trained, d)?.kind
    return k === 'get_started' || k === 'still_not_started'
  })
  g('never fires for somebody who has trained', !anyStart)

  // Three accounts have never trained AND have no program, one of them for
  // 226 days. Both messages above name the first session and send them to the
  // Programs page, so sending either would be a lie landing on an empty
  // screen. What to say instead depends on who owns the gap.
  //
  // A Blueprint client picks their own program, so there is one useful thing
  // to say and one message that says it.
  const bpNoProgram = never({ hasProgram: false, coached: false })
  g('no program -> pick one', dueReminder(bpNoProgram, '2026-10-03')?.kind === 'pick_a_program',
    dueReminder(bpNoProgram, '2026-10-03')?.kind ?? 'silence')
  g('and it is never the first-session message',
    ['2026-10-03', '2026-10-07', '2026-10-12'].every((d) => {
      const k = dueReminder(bpNoProgram, d)?.kind
      return k !== 'get_started' && k !== 'still_not_started'
    }))
  // One message, not two: the same kind and the same key, decided here rather
  // than left for the database to swallow as a duplicate.
  const p2 = dueReminder(bpNoProgram, '2026-10-03')
  const p6 = dueReminder(bpNoProgram, '2026-10-07')
  g('one message, not a ladder', p2?.kind === p6?.kind && p2?.occurrenceKey === p6?.occurrenceKey)
  g('and it stops at the ceiling too', dueReminder(bpNoProgram, '2026-10-13') === null)

  // A coached client's program is the coach's work. He is already shown
  // 'Needs a program' in red on his own list, and telling the client to go
  // and pick one would hand them the blame for it.
  const coachedNoProgram = never({ hasProgram: false, coached: true })
  g('coached and no program -> the app says nothing',
    ['2026-10-03', '2026-10-07', '2026-10-12'].every((d) => dueReminder(coachedNoProgram, d) === null))

  // Nothing to count from.
  g('no signup date -> silence', dueReminder(never({ signedUpAt: null }), '2026-10-03') === null)

  // The brief required that these can be turned off. They ride the training
  // switch rather than adding a fourth one to ignore.
  const muted = { prefs: { ...DEFAULT_PREFS, training: false } }
  g('the training switch silences both',
    dueReminder(never(muted), '2026-10-03') === null &&
    dueReminder(never(muted), '2026-10-07') === null)

  // It sits ABOVE the training-day branch. 2026-10-06 is a Tuesday; this
  // client said they train Tuesdays but has never actually been, and "today is
  // a training day" assumes a habit that has not begun.
  const tue = never({ trainingDays: [2] })
  g('outranks the training-day reminder', dueReminder(tue, '2026-10-06')?.kind === 'get_started',
    dueReminder(tue, '2026-10-06')?.kind ?? 'silence')

  // And once the start ladder is spent they rejoin everybody else, rather than
  // going permanently quiet.
  g('after the ceiling, training days resume', dueReminder(tue, '2026-10-20')?.kind === 'training_day',
    dueReminder(tue, '2026-10-20')?.kind ?? 'silence')
}

console.log('\nTHE WEEKLY CHECK-IN\n')
{
  // 2026-10-04 is a Sunday; 2026-10-05 a Monday. The week they own is the
  // Monday of 2026-09-28.
  // A recent check-in, so the three-missed-weeks give-up rule does not fire.
  const coached = client({ coached: true, lastWorkoutDate: '2026-10-03', checkInWeeks: ['2026-09-21'] })
  const sun = dueReminder(coached, '2026-10-04')
  g('Sunday asks', sun?.kind === 'check_in_due', sun?.kind ?? 'silence')
  g('for the week that is ending', sun?.occurrenceKey === '2026-09-28:ask', sun?.occurrenceKey ?? '')

  // Monday follows up once. A different key, so both can send.
  const mon = dueReminder(client({ coached: true, lastWorkoutDate: '2026-10-04', checkInWeeks: ['2026-09-21'] }), '2026-10-05')
  g('Monday follows up', mon?.occurrenceKey === '2026-10-05:followup', mon?.occurrenceKey ?? '')

  g('Tuesday is silent', dueReminder(client({ coached: true, lastWorkoutDate: '2026-10-05', checkInWeeks: ['2026-09-28'] }), '2026-10-06') === null)
  g('Saturday is silent', dueReminder(client({ coached: true, lastWorkoutDate: '2026-10-09', checkInWeeks: ['2026-09-28'] }), '2026-10-10') === null)

  // Already checked in: nothing to ask for.
  const done = client({ coached: true, lastWorkoutDate: '2026-10-03', checkInWeeks: ['2026-09-28'] })
  g('already checked in -> silence', dueReminder(done, '2026-10-04') === null)

  // Blueprint clients are never asked, because nothing offers them a check-in.
  const bp = client({ coached: false, lastWorkoutDate: '2026-10-03', checkInWeeks: ['2026-09-21'] })
  g('Blueprint is never asked', dueReminder(bp, '2026-10-04') === null)
}

console.log('\nTHE ASK STOPS TOO\n')
{
  // Simulating against the live roster caught this: a coached client 168 days
  // in with no sessions would have been asked twice a week forever.
  //
  // Signed up 1 Jan, which is also past START_CEILING_DAYS — the start ladder
  // has had its two goes and gone quiet, which is what lets this assertion
  // still be about the check-in ask and nothing else.
  const neverTrained = client({ coached: true, lastWorkoutDate: null })
  g('never trained -> never asked to check in', dueReminder(neverTrained, '2026-10-04') === null)

  // Three consecutive ignored weeks and the app stops. The coach already has
  // them flagged at_risk after two.
  const ignored = client({ coached: true, lastWorkoutDate: '2026-10-03', checkInWeeks: [] })
  g('three weeks ignored -> stops asking', dueReminder(ignored, '2026-10-04') === null)

  // Answered recently, so the ask continues as normal.
  const answered = client({
    coached: true,
    lastWorkoutDate: '2026-10-03',
    checkInWeeks: ['2026-09-21'],
  })
  g('a recent check-in keeps the ask alive', dueReminder(answered, '2026-10-04')?.kind === 'check_in_due')

  // Two missed weeks is still within the limit.
  const twoMissed = client({
    coached: true,
    lastWorkoutDate: '2026-10-03',
    checkInWeeks: ['2026-09-14'],
  })
  g('two missed weeks still asks', dueReminder(twoMissed, '2026-10-04')?.kind === 'check_in_due')
}

console.log('\nTRAINING OUTRANKS THE CHECK-IN\n')
{
  // Quiet four days AND a check-in due on the same Sunday: one message, and it
  // is the one about the thing they actually came for.
  const both = client({ coached: true, lastWorkoutDate: '2026-09-30', checkInWeeks: ['2026-09-21'] })
  const r = dueReminder(both, '2026-10-04')
  g('one reminder, not two', r !== null && typeof r.kind === 'string')
  g('and it is the training one', r?.kind === 'quiet_4d', r?.kind ?? 'none')
}

console.log('\nPREFERENCES ARE OBEYED\n')
{
  const noTraining = client({ prefs: { ...DEFAULT_PREFS, training: false } })
  g('training off -> no quiet nudge', dueReminder(noTraining, '2026-10-05') === null)

  const noCheckIns = client({ coached: true, lastWorkoutDate: '2026-10-03', checkInWeeks: ['2026-09-21'], prefs: { ...DEFAULT_PREFS, check_ins: false } })
  g('check-ins off -> no ask', dueReminder(noCheckIns, '2026-10-04') === null)

  // With training off, a coached client can still be asked to check in.
  const onlyCheckIns = client({ coached: true, lastWorkoutDate: '2026-09-30', checkInWeeks: ['2026-09-21'], prefs: { ...DEFAULT_PREFS, training: false } })
  g('the switches are independent', dueReminder(onlyCheckIns, '2026-10-04')?.kind === 'check_in_due')
}

console.log('\nDATES AND TIMEZONES\n')
{
  g('whole days between dates', daysBetween('2026-10-01', '2026-10-05') === 4)
  g('same day is zero', daysBetween('2026-10-05', '2026-10-05') === 0)
  g('across a month boundary', daysBetween('2026-09-28', '2026-10-05') === 7)
  g('garbage is zero, not NaN', daysBetween('nonsense', '2026-10-05') === 0)

  g('Monday of a Sunday is 6 days back', mondayOf('2026-10-04') === '2026-09-28', mondayOf('2026-10-04'))
  g('Monday of a Monday is itself', mondayOf('2026-10-05') === '2026-10-05')
  g('Monday of a Wednesday', mondayOf('2026-10-07') === '2026-10-05')

  // A client five hours behind UTC is on the previous day late at night.
  const lateUtc = new Date('2026-10-06T02:00:00Z')
  g('New York is still on the 5th', localDateFor('America/New_York', lateUtc) === '2026-10-05', localDateFor('America/New_York', lateUtc))
  // No timezone on the row now means the business timezone, not UTC. Every
  // user row in production has a null timezone, and a UTC fallback put the
  // 6pm 'evening' nudge at 2pm Eastern for all of them.
  g('an unset timezone follows New York', localDateFor(null, lateUtc) === '2026-10-05', localDateFor(null, lateUtc))
  g('a bad timezone falls back safely', localDateFor('Not/AZone', lateUtc) === '2026-10-06')

  g('local hour in New York', localHourFor('America/New_York', lateUtc) === 22, String(localHourFor('America/New_York', lateUtc)))
  g('a bad timezone still gives an hour', localHourFor('Not/AZone', lateUtc) === 2)
}


console.log('\nTRAINING DAYS\n')
{
  // 2026-10-06 is a Tuesday (weekday 2).
  const tueThuSat = client({ trainingDays: [2, 4, 6], lastWorkoutDate: '2026-10-05' })
  g('a training day reminds', dueReminder(tueThuSat, '2026-10-06')?.kind === 'training_day')
  g('a rest day is silent', dueReminder(tueThuSat, '2026-10-07') === null)

  // A reminder to do what you have just done is how an app teaches you to
  // ignore it.
  const done = client({ trainingDays: [2, 4, 6], lastWorkoutDate: '2026-10-06' })
  g('already trained today -> silent', dueReminder(done, '2026-10-06') === null)

  // Nobody asked: silence rather than guessing wrong four days a week.
  g('no schedule -> no training reminder',
    dueReminder(client({ trainingDays: null, lastWorkoutDate: '2026-10-05' }), '2026-10-06') === null)
  g('declined to say -> still silent',
    dueReminder(client({ trainingDays: [], lastWorkoutDate: '2026-10-05' }), '2026-10-06') === null)

  g('keyed by the day', dueReminder(tueThuSat, '2026-10-06')?.occurrenceKey === '2026-10-06')

  // "You train Tuesdays and it is Tuesday" is more specific than "you have not
  // trained for four days", so it wins.
  const alsoQuiet = client({ trainingDays: [2], lastWorkoutDate: '2026-10-02' })
  g('training day outranks the quiet ladder', dueReminder(alsoQuiet, '2026-10-06')?.kind === 'training_day')

  const off = client({ trainingDays: [2], lastWorkoutDate: '2026-10-05', prefs: { ...DEFAULT_PREFS, training: false } })
  g('the training switch silences it', dueReminder(off, '2026-10-06') === null)
}

console.log('\nWEEKLY SUMMARY\n')
{
  // 2026-10-05 is a Monday.
  const trained = client({ lastWorkoutDate: '2026-10-03', sessionsThisWeek: 4, sessionsLastWeek: 3 })
  g('Monday with sessions sends', dueReminder(trained, '2026-10-05')?.kind === 'weekly_summary')
  g('keyed by the week', dueReminder(trained, '2026-10-05')?.occurrenceKey === '2026-10-05')
  g('Tuesday sends no summary', dueReminder(trained, '2026-10-06')?.kind !== 'weekly_summary')

  // Telling someone who did not train that they did not train is the guilt
  // message this ladder exists to avoid; the quiet rungs already cover them.
  const idle = client({ lastWorkoutDate: '2026-09-20', sessionsThisWeek: 0, sessionsLastWeek: 0 })
  g('no sessions -> no summary', dueReminder(idle, '2026-10-05')?.kind !== 'weekly_summary')

  const off = client({ lastWorkoutDate: '2026-10-03', sessionsThisWeek: 4, prefs: { ...DEFAULT_PREFS, progress: false } })
  g('the progress switch silences it', dueReminder(off, '2026-10-05')?.kind !== 'weekly_summary')
}
console.log('\n' + (fail === 0 ? 'ALL REMINDER CHECKS PASSED' : `*** ${fail} FAILURES ***`))
if (fail > 0) process.exitCode = 1
