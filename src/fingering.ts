import { black, type Frame } from './score.ts'

export type Side = 'left' | 'right'
export type Assignment = { notes: number[]; fingers: number[] }
export type Pose = Assignment & {
  side: number
  center: number
  positions: number[]
  pressed: boolean[]
  blacks: boolean[]
}
const combinations: number[][][] = Array.from({ length: 6 }, () => [])
for (let mask = 1; mask < 32; mask++) {
  const fingers = [0, 1, 2, 3, 4].filter((f) => mask & (1 << f))
  combinations[fingers.length].push(fingers)
}
// White-key coordinates; adjacent black keys are centered on the separator.
export function keyX(n: number) {
  return Math.floor(n / 12) * 7 + [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6][n % 12]
}
const spans = [
  [0, 3, 4.5, 6, 7.5],
  [0, 0, 2, 3, 4.5],
  [0, 0, 0, 2, 3.5],
  [0, 0, 0, 0, 2.5],
]
type Candidate = Assignment & { cost: number; x: number[]; center: number; previous: number }
function choices(frame: Frame, hand: Side): Candidate[] {
  const sign = hand === 'left' ? -1 : 1
  const notes = [...new Set(frame[hand])].sort((a, b) => sign * (a - b))
  const x = notes.map((n) => keyX(n) * sign)
  if (notes.length > 5 || !notes.length || x.at(-1)! - x[0] > 7.5) return []
  const rows: Candidate[] = []
  for (const fingers of combinations[notes.length]) {
    let cost = 0,
      ok = true
    const centers = x.map((point, i) => point + 2 - fingers[i])
    const center = (Math.min(...centers) + Math.max(...centers)) / 2
    for (let i = 0; i < fingers.length; i++) {
      const f = fingers[i],
        specified = frame.fingering?.[hand]?.[notes[i]]
      if (specified && specified !== f + 1) ok = false
      if (black(notes[i])) cost += [2, 0.05, 0, 0, 1.3][f]
      cost += [0.12, 0.03, 0, 0.08, 0.2][f]
      if (i) {
        const prev = fingers[i - 1],
          gap = x[i] - x[i - 1],
          reach = f - prev
        if (gap > spans[prev][f] || gap < reach * 0.46) ok = false
        cost += 1.4 * (gap - reach) ** 2
      }
    }
    if (x.length > 1 && x.at(-1)! - x[0] >= 4) {
      if (fingers[0] !== 0) cost += 3
      if (fingers.at(-1) !== 4) cost += 2
    }
    if (ok) rows.push({ notes, fingers, cost, center, x, previous: -1 })
  }
  return rows
}
function transition(a: Candidate, b: Candidate) {
  let score = Math.abs(b.center - a.center) * 0.85
  for (let i = 0; i < a.notes.length; i++) {
    const j = b.notes.indexOf(a.notes[i])
    if (j !== -1 && a.fingers[i] !== b.fingers[j]) score += 2.5
  }
  if (a.notes.length === 1 && b.notes.length === 1) {
    const step = b.x[0] - a.x[0],
      df = b.fingers[0] - a.fingers[0]
    if (step && df === 0) score += 4.3
    if (step * df < 0) {
      const thumb = step > 0 ? b.fingers[0] : a.fingers[0]
      const crossing = step > 0 ? a.fingers[0] : b.fingers[0]
      score += thumb === 0 && crossing !== 4 ? 0.45 + Math.abs(crossing - 2) * 0.42 : 6
    }
    if (step * df > 0) score += Math.abs(Math.abs(step) - Math.abs(df)) * 0.48
  }
  return score
}
// Plan the whole phrase in hand order. A rest in one staff need not break
// the phrase when the other hand is playing between two adjacent notes.
export function planHand(frames: Frame[], hand: Side) {
  const plan: (Assignment | null)[] = Array(frames.length).fill(null)
  const rows: { index: number; options: Candidate[] }[] = []
  function finish() {
    if (!rows.length) return
    let best = 0
    const last = rows.at(-1)!.options
    for (let j = 1; j < last.length; j++) if (last[j].cost < last[best].cost) best = j
    for (let i = rows.length - 1; i >= 0; i--) {
      const { index, options } = rows[i],
        choice = options[best]
      plan[index] = { notes: choice.notes, fingers: choice.fingers }
      best = choice.previous
    }
    rows.length = 0
  }
  frames.forEach((frame, index) => {
    if (!frame[hand].length) return
    const options = choices(frame, hand)
    if (!options.length) {
      finish()
      return
    }
    if (rows.length && frame.beat - frames[rows.at(-1)!.index].beat > 6) finish()
    const prev = rows.at(-1)?.options
    if (prev)
      for (const b of options) {
        let min = Infinity
        prev.forEach((a, i) => {
          const value = a.cost + transition(a, b)
          if (value < min) {
            min = value
            b.previous = i
          }
        })
        b.cost += min
      }
    rows.push({ index, options })
  })
  finish()
  // Standard one-octave C-major runs, including a change of thumb position.
  for (let i = 0; i < plan.length; i++) {
    if (!plan[i] || plan[i]!.notes.length !== 1 || plan[i]!.notes[0] % 12 !== 0) continue
    const ids: number[] = []
    for (let j = i; j < plan.length && ids.length < 8; j++) {
      if (!frames[j][hand].length) continue
      if (
        plan[j]?.notes.length !== 1 ||
        frames[j].fingering?.[hand] ||
        (ids.length && frames[j].beat - frames[ids.at(-1)!].beat > 2)
      )
        break
      ids.push(j)
    }
    if (ids.length !== 8) continue
    const ascending = plan[ids[1]]!.notes[0] > plan[i]!.notes[0]
    const run = ascending ? [0, 2, 4, 5, 7, 9, 11, 12] : [0, -1, -3, -5, -7, -8, -10, -12]
    if (!ids.every((j, k) => plan[j]!.notes[0] === plan[i]!.notes[0] + run[k])) continue
    const order = hand === 'right' ? [0, 1, 2, 0, 1, 2, 3, 4] : [4, 3, 2, 1, 0, 2, 1, 0]
    if (!ascending) order.reverse()
    ids.forEach((j, k) => {
      plan[j]!.fingers = [order[k]]
    })
  }
  return plan
}
export function pose(a: Assignment, side: number, axis: (n: number) => number, held: Set<number>): Pose {
  const { notes, fingers } = a
  const points = notes.map(axis)
  const centers = points.map((point, i) => point + (2 - fingers[i]) * side)
  const center = (Math.min(...centers) + Math.max(...centers)) / 2
  // Interpolate unused fingertips between neighboring contacts, keeping
  // their lateral order even for a narrow chord or an extended octave.
  const positions = [0, 1, 2, 3, 4].map((f) => {
    const j = fingers.findIndex((v) => v >= f)
    if (j === -1) return points.at(-1)! + (f - fingers.at(-1)!) * 0.81 * side
    if (j === 0) return points[0] + (f - fingers[0]) * 0.86 * side
    return (
      points[j - 1] +
      ((points[j] - points[j - 1]) * (f - fingers[j - 1])) / (fingers[j] - fingers[j - 1])
    )
  })
  return {
    notes,
    side,
    center,
    positions,
    fingers,
    pressed: notes.map((n) => held.has(n)),
    blacks: notes.map(black),
  }
}
