import { test } from 'node:test'
import assert from 'node:assert/strict'
import { books } from '../src/score.ts'
import { PracticeLog } from '../src/coach.ts'
import { RhythmJudge } from '../src/rhythm.ts'

test('wait mode uses normalized pace, reports pauses, excludes wrong keys and touchscreen velocity', () => {
  const log = new PracticeLog()
  const song = books[0]
  log.begin(song, 'right', 84, '跟弹', 0, 0)
  log.key(63, 127, false, 0)
  log.press(0, 63, 0, '错音')
  for (const [i, at] of [100, 600, 1100, 1600, 2800].entries()) {
    const n = song.frames[i].right[0]
    log.key(n, 50 + i * 10, i === 4, at)
    log.press(i, n, at, '跟弹')
    log.release(n, at + (i === 2 ? 250 : 460))
  }
  const { summary: s } = log.finish(3500)!
  assert.equal(s.measuredBpm, 120)
  assert.equal(s.overall.matched, 5)
  assert.equal(s.overall.midi, 4)
  assert.equal(s.overall.wrong, 1)
  assert.equal(s.overall.pauses, 1)
  assert.equal(s.overall.short, 1)
  assert.equal(s.overall.meanVelocity, 65)
  assert.equal(s.overall.late, 0)
  assert.equal(s.overall.meanAbsMs, null)
  assert.equal(s.overall.missed, 0)
  assert.equal(s.bars.find((b) => b.bar === 2)?.pauses, 1)
  assert.ok(!JSON.stringify(s).includes(song.title))
  assert.ok(!JSON.stringify(s).includes('strokes'))
})
test('chords, limited samples, recent take and versioned advice', () => {
  const l = new PracticeLog(),
    song = books[0]
  l.begin(song, 'both', 84, '跟弹', 0, 0)
  for (const [i, n] of [48, 52, 55, 60].entries()) {
    l.key(n, i === 3 ? 78 : 45, false, i * 25)
    l.press(0, n, i * 25, '跟弹')
  }
  l.finish(100)
  const s = l.report()!.summary
  assert.equal(s.overall.chords, 1)
  assert.equal(s.overall.meanSpreadMs, 75)
  assert.equal(s.overall.leftVelocity, 45)
  assert.equal(s.overall.rightVelocity, 78)
  assert.equal(s.measuredBpm, null)
  const prev = l.revision
  l.remember(prev, 'first')
  assert.equal(l.advice, 'first')
  l.begin(song, 'right', 84, '跟弹', 0, 900)
  l.key(60, 88, true, 1000)
  l.press(1, 60, 1000, '跟弹')
  l.finish(1100)
  l.remember(prev, 'stale')
  assert.equal(l.advice, undefined)
  assert.equal(l.report()!.summary.overall.midi, 0)
  assert.equal(l.report()!.summary.overall.matched, 1)
  l.reset()
  assert.equal(l.report(), null)
})
test('timed review agrees with rhythm judge for each note including missed chord members', () => {
  const song = books[0],
    l = new PracticeLog(),
    j = new RhythmJudge(song, 'both', 0, 1, 0, 500)
  l.begin(song, 'both', 120, '节奏', -Infinity, -150)
  j.onMiss = (i) => l.miss(i)
  for (const [n, t] of [
    [48, -120],
    [60, 0],
    [60, 605],
    [61, 610],
  ]) {
    const feedback = j.press(n, t)!
    l.key(n, 60, false, t)
    l.press(feedback.frame ?? 1, n, t, feedback)
    l.release(n, t + 500)
  }
  j.expire(Infinity)
  l.finish(1200)
  const m = l.report()!.summary.overall
  assert.deepEqual([m.early, m.late, m.onBeat, m.wrong, m.missed, m.meanAbsMs], [1, 1, 1, 1, 2, 75])
  assert.equal(m.releases, 3)
  assert.equal(m.chords, 1)
})

test('record only player events inside a take and freeze on stop, omitting truncated releases', () => {
  const log = new PracticeLog()
  log.key(60, 80, false, 0)
  log.press(0, 60, 0, '跟弹')
  assert.equal(log.report(), null)
  log.begin(books[0], 'right', 84, '跟弹', 0, 100)
  log.key(60, 100, false, 150)
  log.press(0, 60, 150, '跟弹')
  log.release(60, 420)
  log.key(62, 40, false, 430)
  log.press(1, 62, 430, '错音')
  const frozen = log.finish(475)!
  log.release(62, 600)
  log.key(60, 95, false, 700)
  assert.deepEqual(frozen.keys, [
    { note: 60, velocity: 100, at: 50, up: 320, mark: '跟弹' },
    { note: 62, velocity: 40, at: 330, mark: '错音' },
  ])
  assert.equal(frozen.duration, 375)
  assert.ok(!JSON.stringify(frozen.summary).includes('keys'))
  log.begin(books[0], 'right', 84, '示范')
  log.miss(2)
  assert.equal(log.finish(), null)
  assert.equal(log.report(), frozen)
})
test('mid-demo recording, looping and tempo changes preserve a single take', () => {
  const log = new PracticeLog(),
    song = books[0]
  log.begin(song, 'right', 10.5, '示范', 0.6, 0)
  log.miss(0)
  log.key(60, 70, false, 100)
  log.press(1, 60, 100, { frame: 1, mark: '准拍', ms: 0, note: 60 }, 1, 1)
  log.rate(42)
  log.release(60, 3800, 2)
  log.miss(2)
  log.round()
  log.miss(0)
  const s = log.finish(4000)!.summary
  assert.deepEqual(
    [s.demo, s.timed, s.minBpm, s.maxBpm, s.overall.missed, s.overall.short, s.overall.long],
    [true, true, 10.5, 42, 2, 0, 0],
  )
})
test('tempo change preserves used targets and hit positions', () => {
  const j = new RhythmJudge(books[0], 'right', 0, 2, 0, 500)
  assert.equal(j.press(60, 0)?.mark, '准拍')
  j.retime(1000)
  j.release(60, 950)
  assert.equal(j.hits.get(60)?.up, 0.95)
  assert.equal(j.press(60, 1100)?.mark, '拖拍')
  assert.equal(j.press(67, 2000)?.mark, '准拍')
  j.expire(Infinity)
  assert.equal(j.totals.漏音, 0)
})
