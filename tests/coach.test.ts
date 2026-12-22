import { test } from 'node:test'
import assert from 'node:assert/strict'
import { books } from '../src/score.ts'
import { PracticeLog } from '../src/coach.ts'
import { RhythmJudge } from '../src/rhythm.ts'

test('wait mode uses normalized pace, reports pauses, excludes wrong keys and touchscreen velocity', () => {
  const log = new PracticeLog()
  const song = books[0]
  log.press(song, 'right', 84, 0, 63, 127, false, 0, '错音')
  for (const [i, at] of [100, 600, 1100, 1600, 2800].entries()) {
    const n = song.frames[i].right[0]
    log.press(song, 'right', 84, i, n, 50 + i * 10, i === 4, at, '跟弹')
    log.release(n, at + (i === 2 ? 250 : 460))
  }
  const { summary: s } = log.report()!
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
  for (const [i, n] of [48, 52, 55, 60].entries())
    l.press(song, 'both', 84, 0, n, i === 3 ? 78 : 45, false, i * 25, '跟弹')
  const s = l.report()!.summary
  assert.equal(s.overall.chords, 1)
  assert.equal(s.overall.meanSpreadMs, 75)
  assert.equal(s.overall.leftVelocity, 45)
  assert.equal(s.overall.rightVelocity, 78)
  assert.equal(s.measuredBpm, null)
  const prev = l.revision
  l.remember(prev, 'first')
  l.split()
  assert.equal(l.advice, 'first')
  l.press(song, 'right', 84, 1, 60, 88, true, 1000, '跟弹')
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
  l.begin(song, 'both', 120, true)
  j.onMiss = (i) => l.miss(i)
  for (const [n, t] of [
    [48, -120],
    [60, 0],
    [60, 605],
    [61, 610],
  ]) {
    const feedback = j.press(n, t)!
    l.press(song, 'both', 120, feedback.frame ?? 1, n, 60, false, t, feedback)
    l.release(n, t + 500)
  }
  j.expire(Infinity)
  const m = l.report()!.summary.overall
  assert.deepEqual([m.early, m.late, m.onBeat, m.wrong, m.missed, m.meanAbsMs], [1, 1, 1, 1, 2, 75])
  assert.equal(m.releases, 3)
  assert.equal(m.chords, 1)
})
