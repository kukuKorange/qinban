import { type Song, type Hand } from './score.ts'
import type { Feedback, Mark } from './rhythm.ts'

type Stroke = {
  frame: number
  at: number
  kind: Mark | '跟弹'
  velocity?: number
  left?: boolean
  offset?: number
  held?: number
  length?: number
  chord?: number
  gap?: number
}
type Take = { song: Song; hand: Hand; bpm: number; timed: boolean; strokes: Stroke[] }

const avg = (a: number[]) => (a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length) : null)
const median = (a: number[]) => {
  if (!a.length) return null
  const sorted = [...a].sort((a, b) => a - b)
  return (sorted[Math.floor((a.length - 1) / 2)] + sorted[Math.floor(a.length / 2)]) / 2
}
function stats(bar: number, events: Stroke[], quarter: number | null) {
  const played = events.filter((e) => e.kind !== '错音' && e.kind !== '漏音')
  const velocities = played.flatMap((e) => (e.velocity === undefined ? [] : [e.velocity]))
  const side = (left: boolean) =>
    played.flatMap((e) => (e.left === left && e.velocity !== undefined ? [e.velocity] : []))
  const offsets = played.flatMap((e) => (e.offset === undefined ? [] : [Math.abs(e.offset)]))
  const chords = played.flatMap((e) => (e.chord === undefined ? [] : [e.chord]))
  const lengths = played.flatMap((e) =>
    e.held !== undefined && quarter && e.length ? [e.held / (quarter * e.length)] : [],
  )
  const count = (k: Mark) => events.filter((e) => e.kind === k).length
  const mean = velocities.reduce((sum, n) => sum + n, 0) / Math.max(1, velocities.length)
  const velocitySD =
    velocities.length >= 4
      ? Math.round(
          Math.sqrt(velocities.reduce((sum, n) => sum + (n - mean) ** 2, 0) / velocities.length),
        )
      : null
  const loudest = velocities.length ? velocities.reduce((a, b) => Math.max(a, b)) : null
  const softest = velocities.length ? velocities.reduce((a, b) => Math.min(a, b)) : null
  return {
    bar,
    matched: played.length,
    wrong: count('错音'),
    missed: count('漏音'),
    early: count('抢拍'),
    late: count('拖拍'),
    onBeat: count('准拍'),
    meanAbsMs: avg(offsets),
    pauses: quarter ? played.filter((e) => e.gap !== undefined && e.gap > quarter * 1.5).length : 0,
    midi: velocities.length,
    softest,
    loudest,
    meanVelocity: avg(velocities),
    velocitySD,
    leftVelocity: avg(side(true)),
    rightVelocity: avg(side(false)),
    releases: lengths.length,
    short: lengths.filter((r) => r < 0.88).length,
    long: lengths.filter((r) => r > 1.12).length,
    chords: chords.length,
    meanSpreadMs: avg(chords),
  }
}

export type Metrics = ReturnType<typeof stats>
export type Report = ReturnType<typeof analyze>
function analyze(take: Take) {
  const { song, hand, bpm, timed, strokes } = take
  const groups = new Map<number, Stroke[]>()
  const gaps: number[] = []
  for (const s of strokes) {
    const bar = Math.floor(song.frames[s.frame].beat / song.beats) + 1
    if (!groups.has(bar)) groups.set(bar, [])
    groups.get(bar)!.push(s)
    if (s.gap !== undefined) gaps.push(s.gap)
  }
  // In wait-for-correct mode a pause is not evidence of playing behind a click.
  const quarter = timed ? 60000 / bpm : gaps.length >= 3 ? median(gaps) : null
  const overall = stats(0, strokes, quarter)
  const bars = [...groups].map(([bar, events]) => stats(bar, events, quarter))
  const priority = (m: Metrics) =>
    3 * (m.wrong + m.missed) +
    2 * (m.early + m.late + m.pauses) +
    m.short +
    m.long +
    (m.meanSpreadMs ?? 0) / 100
  const focus = bars.sort((a, b) => priority(b) - priority(a)).slice(0, 4)
  return {
    title: song.title,
    hand,
    summary: {
      timed,
      bpm,
      part: hand === 'both' ? 0 : hand === 'left' ? 1 : 2,
      measuredBpm: !timed && quarter ? Math.round(60000 / quarter) : null,
      intervals: gaps.length,
      overall,
      bars: focus,
    },
  }
}

// A page-local take. No score, pitch sequence, title or raw event leaves the page.
export class PracticeLog {
  private take?: Take
  private pending = true
  private held = new Map<number, Stroke>()
  private first?: Stroke
  private grouped = new Set<number>()
  private starts = new Map<number, Stroke>()
  private version = 0
  private cached?: { version: number; text: string }
  get advice() {
    return this.cached?.version === this.version ? this.cached.text : undefined
  }
  get revision() {
    return this.version
  }
  remember(version: number, text: string) {
    if (version === this.version) this.cached = { version, text }
  }
  split() {
    this.pending = true
    this.held.clear()
    this.first = undefined
    this.grouped.clear()
    this.starts.clear()
  }
  begin(song: Song, hand: Hand, bpm: number, timed: boolean) {
    this.split()
    this.pending = false
    this.take = { song, hand, bpm, timed, strokes: [] }
    this.version++
  }
  reset() {
    this.split()
    this.take = undefined
    this.cached = undefined
    this.version++
  }
  completeGroup() {
    this.grouped.clear()
  }
  miss(frame: number) {
    if (this.take?.timed && !this.pending) this.add({ frame, at: 0, kind: '漏音' })
  }
  private add(stroke: Stroke) {
    const take = this.take!
    if (take.strokes.length >= 30000) take.strokes.splice(0, 5000)
    take.strokes.push(stroke)
    this.version++
  }
  release(n: number, at: number) {
    const hit = this.held.get(n)
    if (hit) {
      hit.held = Math.max(0, at - hit.at)
      this.held.delete(n)
      this.version++
    }
  }
  press(
    song: Song,
    hand: Hand,
    bpm: number,
    frame: number,
    n: number,
    velocity: number,
    touch: boolean,
    at: number,
    result: Feedback | '跟弹' | '错音',
    length?: number,
  ) {
    const timed = typeof result !== 'string'
    if (
      this.pending ||
      !this.take ||
      this.take.song !== song ||
      this.take.hand !== hand ||
      this.take.bpm !== bpm ||
      this.take.timed !== timed
    )
      this.begin(song, hand, bpm, timed)
    const kind = typeof result === 'string' ? result : result.mark
    const s: Stroke = { frame, at, kind }
    this.add(s)
    if (kind === '错音') return
    const f = song.frames[frame]
    s.velocity = touch ? undefined : velocity
    s.left = hand !== 'right' && f.left.includes(n)
    s.length = length ?? f.lengths?.[n] ?? f.duration
    if (typeof result !== 'string') s.offset = result.ms
    this.held.set(n, s)
    if (timed) {
      const start = this.starts.get(frame)
      if (start === undefined) this.starts.set(frame, s)
      else {
        // A chord contributes one spread measurement, even with three or more keys.
        start.chord = Math.round(at - start.at)
      }
    } else {
      if (!this.first || this.first.frame !== frame || !this.grouped.size) {
        if (this.first) {
          const beats = f.beat - song.frames[this.first.frame].beat
          if (beats > 0 && at > this.first.at) s.gap = (at - this.first.at) / beats
        }
        this.grouped.clear()
        this.first = s
      } else if (!this.grouped.has(n)) this.first.chord = Math.round(at - this.first.at)
      this.grouped.add(n)
    }
  }
  report() {
    return this.take?.strokes.length ? analyze(this.take) : null
  }
}
