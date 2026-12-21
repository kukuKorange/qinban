import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Gate, books, required, name, degree, nextTarget } from '../src/score.ts'
test('left-hand chord waits for all simultaneous keys', () => {
  const gate = new Gate(),
    target = required(books[0].frames[0], 'left')
  assert.deepEqual(target, [48, 52, 55])
  for (const k of [48, 52, 59]) assert.equal(gate.push(k, true, target), false)
  gate.push(48, false, target)
  assert.equal(gate.push(55, true, target), false)
  assert.equal(gate.push(48, true, target), true)
})
test('held keys never pass a repeated note', () => {
  const g = new Gate()
  assert.equal(g.push(60, true, [60]), true)
  assert.equal(g.push(60, true, [60]), false)
  g.push(60, false, [60])
  assert.equal(g.push(60, true, [60]), true)
  g.clear()
  assert.equal(g.held.size, 0)
  assert.equal(g.fresh.size, 0)
})
test('seek forgets partial chords and does not auto-pass empty frames', () => {
  const g = new Gate()
  g.push(60, true, [60, 64])
  g.seek()
  assert.equal(g.push(64, true, [60, 64]), false)
  assert.equal(g.push(65, true, []), false)
})
test('built-in pieces are ordered and playable', () => {
  for (const song of books)
    for (const [i, f] of song.frames.entries()) {
      if (i) assert.ok(song.frames[i - 1].beat < f.beat)
      assert.ok(f.right.length)
      for (const n of required(f, 'both')) assert.ok(n >= 36 && n <= 96)
    }
  assert.equal(name(60), 'C4')
  assert.equal(degree(60), '1')
})

test('only the next playable event of the selected hand becomes the target', () => {
  const f = books[0].frames
  assert.equal(nextTarget(f, 'left', 1), 4)
  assert.equal(nextTarget(f, 'right', 1), 1)
  assert.equal(nextTarget(f, 'both', 1), 1)
  assert.equal(nextTarget(f, 'left', 1, 3), f.length)
  const first = nextTarget(f, 'left', 4)
  assert.equal(nextTarget(f, 'left', first + 1), 7)
})
