import { type Song, type Hand } from './score.ts'
import type { Feedback, Mark } from './rhythm.ts'

type Stroke = {
  frame: number
  at: number
  kind: Mark | '跟弹'
  velocity?: number
  left?: boolean
  offset?: number
  downBeat?: number
  heldBeats?: number
  held?: number
  length?: number
  chord?: number
  gap?: number
}
export type Source = '跟弹' | '节奏' | '示范'
type Key = {
  note: number
  at: number
  velocity?: number
  up?: number
  mark?: Mark | '跟弹'
  offset?: number
}
type Take = {
  song: Song
  hand: Hand
  bpm: number
  minBpm: number
  maxBpm: number
  source: Source
  strokes: Stroke[]
  keys: Key[]
  start: number
  duration: number
}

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
    e.held !== undefined && quarter && e.length ? [(e.heldBeats ?? e.held / quarter) / e.length] : [],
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
  const { song, hand, bpm, source, strokes, keys, duration, minBpm, maxBpm } = take
  const timed = source !== '跟弹'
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
    source,
    keys,
    duration,
    songLength: song.frames.length,
    hand,
    summary: {
      timed,
      demo: source === '示范',
      minBpm,
      maxBpm,
      bpm,
      part: hand === 'both' ? 0 : hand === 'left' ? 1 : 2,
      measuredBpm: !timed && quarter ? Math.round(60000 / quarter) : null,
      intervals: gaps.length,
      overall,
      bars: focus,
    },
  }
}

// Raw keyboard data stays on this device. Only Report.summary can go to the coach.
const storageKey = 'qinban.lastRecording.v1'
export class PracticeLog {
  private take?: Take
  private down = new Map<number, Key>()
  private held = new Map<number, Stroke>()
  private first?: Stroke
  private grouped = new Set<number>()
  private starts = new Map<number, Stroke>()
  private version = 0
  private latest: Report | null = null
  private floor = -Infinity
  advice?: string
  saved = false
  constructor() {
    try {
      if (typeof window === 'undefined') return
      const stored = JSON.parse(localStorage.getItem(storageKey) || 'null')
      if (stored?.report?.summary?.overall && Array.isArray(stored.report.keys)) {
        this.latest = stored.report
        this.advice = stored.advice
        this.saved = true
      }
    } catch {
      /* Private browsing may restrict storage. */
    }
  }
  get revision() {
    return this.version
  }
  get active() {
    return !!this.take
  }
  get started() {
    return this.take?.start ?? 0
  }
  get count() {
    return this.take?.keys.length ?? 0
  }
  get source() {
    return this.take?.source
  }
  private save() {
    this.saved = false
    try {
      if (typeof window === 'undefined') return
      if (this.latest)
        localStorage.setItem(storageKey, JSON.stringify({ report: this.latest, advice: this.advice }))
      else localStorage.removeItem(storageKey)
      this.saved = true
    } catch {
      /* Still available in this tab. */
    }
  }
  remember(version: number, text: string) {
    if (version !== this.version || !this.latest) return
    this.advice = text
    this.save()
  }
  round() {
    this.floor = -Infinity
    this.held.clear()
    this.first = undefined
    this.grouped.clear()
    this.starts.clear()
  }
  begin(
    song: Song,
    hand: Hand,
    bpm: number,
    source: Source,
    fromBeat = -Infinity,
    at = performance.now(),
  ) {
    this.round()
    this.down.clear()
    this.floor = fromBeat
    this.take = {
      song,
      hand,
      bpm,
      source,
      minBpm: bpm,
      maxBpm: bpm,
      strokes: [],
      keys: [],
      start: at,
      duration: 0,
    }
    this.version++
  }
  rate(bpm: number) {
    const t = this.take
    if (!t) return
    if (!t.keys.length && !t.strokes.length) t.minBpm = t.maxBpm = bpm
    t.bpm = bpm
    t.minBpm = Math.min(t.minBpm, bpm)
    t.maxBpm = Math.max(t.maxBpm, bpm)
  }
  finish(at = performance.now()) {
    const t = this.take
    if (!t) return this.latest
    this.take = undefined
    this.down.clear()
    this.round()
    if (!t.keys.length) return null
    t.duration = Math.max(0, Math.round(at - t.start))
    this.latest = analyze(t)
    this.advice = undefined
    this.save()
    return this.latest
  }
  reset() {
    this.round()
    this.down.clear()
    this.take = undefined
    this.latest = null
    this.advice = undefined
    this.version++
    this.save()
  }
  completeGroup() {
    this.grouped.clear()
  }
  miss(frame: number) {
    const t = this.take
    if (t && t.source !== '跟弹' && t.song.frames[frame].beat >= this.floor)
      t.strokes.push({ frame, at: 0, kind: '漏音' })
  }
  key(n: number, v: number, touch: boolean, at: number) {
    const t = this.take
    if (!t) return
    const k: Key = {
      note: n,
      velocity: touch ? undefined : v,
      at: Math.max(0, Math.round(at - t.start)),
    }
    this.down.set(n, k)
    t.keys.push(k)
  }
  release(n: number, at: number, beat?: number) {
    const key = this.down.get(n)
    if (key && this.take) key.up = Math.max(key.at, Math.round(at - this.take.start))
    this.down.delete(n)
    const hit = this.held.get(n)
    if (hit) {
      hit.held = Math.max(0, at - hit.at)
      if (beat !== undefined && hit.downBeat !== undefined)
        hit.heldBeats = Math.max(0, beat - hit.downBeat)
      this.held.delete(n)
    }
  }
  press(
    frame: number,
    n: number,
    at: number,
    result: Feedback | '跟弹' | '错音',
    length?: number,
    beat?: number,
  ) {
    const take = this.take
    const key = this.down.get(n)
    if (!take || !key) return
    const { song, hand } = take
    const timed = take.source !== '跟弹'
    const kind = typeof result === 'string' ? result : result.mark
    key.mark = kind
    if (typeof result !== 'string' && kind !== '错音') key.offset = result.ms
    const s: Stroke = { frame, at, kind, downBeat: beat }
    take.strokes.push(s)
    if (kind === '错音') return
    const f = song.frames[frame]
    s.velocity = key.velocity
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
    return this.latest
  }
}
