import { required, type Frame, type Hand } from './score.ts'

export type Span = { frame: number; note: number; from: number; until: number; left: boolean }
export type Hit = { down: number; up?: number }

// The unit here is a quarter note, including when the metronome counts dotted beats.
export function spans(frames: Frame[], hand: Hand) {
  const live = new Map<number, Span>()
  const at = frames.map((f, frame) => {
    for (const [n, s] of live) if (s.until <= f.beat) live.delete(n)
    for (const note of required(f, hand)) {
      const prior = live.get(note)
      if (prior) prior.until = f.beat
      live.set(note, {
        note,
        frame,
        from: f.beat,
        until: f.beat + (f.lengths?.[note] ?? f.duration),
        left: hand !== 'right' && f.left.includes(note),
      })
    }
    return [...live.values()].sort((a, b) => a.note - b.note)
  })
  return at
}

export function progress(s: Span, beat: number, hit: Hit | undefined, demo: boolean) {
  const duration = s.until - s.from
  const fraction = (value: number) => Math.max(0, Math.min(1, value / duration))
  const target = fraction(beat - s.from)
  const held = hit ? Math.max(0, (hit.up ?? beat) - hit.down) : 0
  const actual = demo ? target : fraction(held)
  const status = demo
    ? target >= 1
      ? '松开'
      : '示范'
    : hit?.up !== undefined
      ? actual < 0.88
        ? '早松'
        : held > duration * 1.12
          ? '过长'
          : '到位'
      : hit
        ? actual >= 1 || target >= 1
          ? '松开'
          : '按住'
        : beat < s.from
          ? '准备'
          : target >= 1
            ? '已过'
            : '按下'
  return { actual, target, status }
}
