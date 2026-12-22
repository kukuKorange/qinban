import type { Hit } from './duration.ts'
import { required, type Song, type Hand } from './score.ts'
export type Mark = '准拍' | '抢拍' | '拖拍' | '漏音' | '错音'
export type Feedback = { frame?: number; mark: Mark; ms: number; note: number }
export type Totals = Record<Mark, number>
export function totals(): Totals {
  return { 准拍: 0, 抢拍: 0, 拖拍: 0, 漏音: 0, 错音: 0 }
}
type Attack = { frame: number; note: number; time: number; used: boolean }
export class RhythmJudge {
  onMiss?: (frame: number) => void
  targets: Attack[] = []
  totals = totals()
  pending = 0
  hits = new Map<number, Hit>()
  held = new Map<number, Hit>()
  origin: number
  quarter: number
  position(ms: number) {
    return this.origin + ms / this.quarter
  }
  release(note: number, now: number) {
    const hit = this.held.get(note)
    if (hit) hit.up = this.position(now)
    this.held.delete(note)
  }
  tolerance: number
  window: number
  // Targets are measured from the score origin. Scale them with the clock
  // without losing hits, consumption state, or notes already held in beats.
  retime(quarter: number) {
    if (quarter === this.quarter) return
    for (const t of this.targets) t.time = (t.time / this.quarter) * quarter
    this.quarter = quarter
    this.window = Math.min(240, quarter * 0.42)
    this.tolerance = Math.min(85, quarter * 0.14)
  }
  constructor(song: Song, hand: Hand, first: number, last: number, origin: number, msPerBeat: number) {
    this.origin = origin
    this.quarter = msPerBeat
    this.window = Math.min(240, msPerBeat * 0.42)
    this.tolerance = Math.min(85, msPerBeat * 0.14)
    for (let i = first; i <= last; i++) {
      const f = song.frames[i]
      for (const note of required(f, hand))
        this.targets.push({ frame: i, note, time: (f.beat - origin) * msPerBeat, used: false })
    }
  }
  expire(now: number): Feedback | null {
    let result: Feedback | null = null
    while (this.pending < this.targets.length && this.targets[this.pending].time + this.window < now) {
      const t = this.targets[this.pending++]
      if (!t.used) {
        this.totals.漏音++
        this.onMiss?.(t.frame)
        result = { mark: '漏音', note: t.note, ms: 0 }
      }
    }
    return result
  }
  press(note: number, now: number): Feedback | null {
    if (now < -this.window) return null
    this.expire(now)
    let best: Attack | undefined
    for (let i = this.pending; i < this.targets.length; i++) {
      const t = this.targets[i]
      if (t.time > now + this.window) break
      if (!t.used && t.note === note && (!best || Math.abs(t.time - now) < Math.abs(best.time - now)))
        best = t
    }
    if (!best) {
      this.totals.错音++
      return { mark: '错音', ms: 0, note }
    }
    best.used = true
    const hit = { down: this.position(now) }
    this.hits.set(best.frame * 128 + note, hit)
    this.held.set(note, hit)
    const diff = now - best.time
    const mark: Mark = Math.abs(diff) <= this.tolerance ? '准拍' : diff < 0 ? '抢拍' : '拖拍'
    this.totals[mark]++
    return { mark, ms: Math.round(diff), note, frame: best.frame }
  }
}
export function pulsesPerBar(song: Song) {
  const [num, den] = song.meter.split('/').map(Number)
  return den === 8 && num >= 6 && num % 3 === 0 ? num / 3 : num
}
export function grid(song: Song, index: number, end: number, bpm: number, loopEnd?: number) {
  const quarter = 60000 / bpm
  const origin = Math.floor(song.frames[index].beat / song.beats) * song.beats
  const first = song.frames.findIndex((f) => f.beat >= origin)
  let finish = song.frames[end].beat
  if (loopEnd === undefined) {
    for (let i = first; i <= end; i++) {
      const f = song.frames[i]
      finish = Math.max(finish, f.beat + f.duration)
    }
  }
  const bars = Math.max(1, Math.ceil(((loopEnd ?? finish) - origin) / song.beats - 1e-8))
  const pulses = pulsesPerBar(song)
  const pulse = (song.beats * quarter) / pulses
  return {
    quarter,
    origin,
    first,
    bars,
    pulses,
    pulse,
    lead: pulses * pulse,
    length: bars * pulses * pulse,
  }
}
