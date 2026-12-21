import { test } from 'node:test'
import assert from 'node:assert/strict'
import { books, type Frame } from '../src/score.ts'
import { keyX, planHand, pose } from '../src/fingering.ts'
import { grid, RhythmJudge } from '../src/rhythm.ts'
function single(n: number): Frame {
  return { beat: 0, duration: 1, left: [n - 12], right: [n] }
}
test('right and left C major, thumb crossings in both directions', () => {
  const scale = [60, 62, 64, 65, 67, 69, 71, 72].map(single)
  for (const hand of ['left', 'right'] as const) {
    const digits = hand === 'right' ? '12312345' : '54321321'
    const line = (a: Frame[]) =>
      planHand(a, hand)
        .map((p) => p!.fingers[0] + 1)
        .join('')
    assert.equal(line(scale), digits)
    assert.equal(line([...scale].reverse()), digits.split('').reverse().join(''))
  }
})
test('all beginner notes map to the right key, thumb order mirrored, no duplicated fingers', () => {
  for (const s of books)
    for (const h of ['left', 'right'] as const) {
      const sign = h === 'left' ? -1 : 1
      const assignments = planHand(s.frames, h)
      s.frames.forEach((f, i) => {
        if (!f[h].length) return
        const p = pose(assignments[i]!, sign, keyX, new Set(f[h]))
        assert.equal(new Set(p.fingers).size, f[h].length)
        p.notes.forEach((note, j) => {
          assert.equal(p.positions[p.fingers[j]], keyX(note))
          assert.equal(p.fingers[j] + 1, f.fingering![h]![note])
          assert.equal(p.pressed[j], true)
        })
      })
    }
})
test('editorial fingering is honored; unsupported spans are not faked', () => {
  const f = single(61)
  f.fingering = { right: { 61: 4 } }
  assert.deepEqual(planHand([f], 'right')[0]?.fingers, [3])
  assert.equal(planHand([{ ...f, right: [45, 82] }], 'right')[0], null)
  assert.equal(planHand([{ ...f, right: [60, 61, 62, 63, 64, 65] }], 'right')[0], null)
  const pair = planHand([{ ...single(60), right: [60, 62] }], 'right')[0]!
  assert.equal(pair.fingers[1] - pair.fingers[0], 1)
})
test('pitch-independent timing for each chord member, early/late and missed notes', () => {
  const j = new RhythmJudge(books[0], 'both', 0, 1, 0, 500)
  assert.equal(j.press(48, -400), null)
  assert.equal(j.press(48, -110)?.mark, '抢拍')
  assert.equal(j.press(52, 0)?.mark, '准拍')
  assert.equal(j.press(55, 120)?.mark, '拖拍')
  assert.equal(j.press(61, 130)?.mark, '错音')
  assert.equal(j.press(60, 500)?.mark, '准拍')
  j.expire(900)
  assert.deepEqual(j.totals, { 准拍: 2, 抢拍: 1, 拖拍: 1, 漏音: 1, 错音: 1 })
})
test('one bar count-in, different meters and loop origin', () => {
  const s = books[0]
  const t = grid(s, 5, 6, 120)
  assert.equal(t.first, 4)
  assert.equal(t.origin, 4)
  assert.equal(t.lead, 2000)
  assert.equal(t.length, 2000)
  for (const [meter, pulses] of [
    ['3/4', 3],
    ['6/8', 2],
  ] as const) {
    const g = grid({ ...s, meter, beats: 3 }, 0, 2, 90)
    assert.equal(g.lead, 2000)
    assert.equal(g.pulses, pulses)
  }
})

import { spans, progress } from '../src/duration.ts'
test('per-key lengths persist across other attacks and stop at rearticulation', () => {
  const timeline = spans(
    [
      { ...single(60), lengths: { 48: 4, 60: 0.5 } },
      { ...single(62), beat: 1, left: [] },
      { ...single(60), beat: 2 },
    ],
    'both',
  )
  assert.deepEqual(
    timeline[0].map((s) => s.until),
    [2, 0.5],
  )
  assert.deepEqual(
    timeline[1].map((s) => s.note),
    [48, 62],
  )
  assert.equal(progress(timeline[0][0], 1, undefined, true).actual, 0.5)
})
test('measured hold is per key and freezes on release, even across another beat', () => {
  const j = new RhythmJudge(books[0], 'both', 0, 1, 0, 500)
  j.press(48, 0)
  j.press(60, 40)
  j.release(60, 140)
  const line = spans(books[0].frames, 'both')[0]
  const at = (n: number, ms: number) =>
    progress(line.find((s) => s.note === n)!, j.position(ms), j.hits.get(n), false)
  assert.equal(at(60, 400).status, '早松')
  assert.equal(at(60, 400).actual, 0.2)
  assert.equal(at(48, 400).actual, 0.8)
  assert.equal(at(48, 510).status, '松开')
  j.release(48, 540)
  assert.equal(at(48, 600).status, '到位')
  j.press(60, 500)
  j.release(60, 1200)
  assert.equal(j.hits.get(60)?.up, 0.28)
  assert.equal(
    progress({ ...line[3], from: 1, until: 2 }, 2.4, j.hits.get(128 + 60), false).status,
    '过长',
  )
})

test('long final note continues over barline but selected loops end on their boundary', () => {
  const song = { ...books[0], frames: [{ ...single(60), duration: 6 }] }
  assert.equal(grid(song, 0, 0, 120).length, 4000)
  assert.equal(grid(song, 0, 0, 120, 4).length, 2000)
})
