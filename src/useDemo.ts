import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { soundNote, tick } from './link'
import type { Song, Hand } from './score'
import { RhythmJudge, pulsesPerBar } from './rhythm'
import type { PracticeLog } from './coach'
import type { Span } from './duration'

export function useDemo(
  song: Song,
  hand: Hand,
  log: PracticeLog,
  metronome: boolean,
  timeline: Span[][],
  tempo: number,
  sound: boolean,
  range: [number, number, number] | null,
  locate: (index: number) => void,
  completed: () => void,
) {
  const frames = song.frames
  const count = pulsesPerBar(song)
  const pulse = song.beats / count
  const lastClick = useRef(-1)
  const [light, setLight] = useState(0)
  const judge = useRef<RhythmJudge | null>(null)
  function round(first: number, beat: number) {
    log.round()
    const j = new RhythmJudge(song, hand, first, range?.[1] ?? frames.length - 1, beat, quarter)
    j.onMiss = (i) => log.miss(i)
    judge.current = j
    lastClick.current = Math.floor(beat / pulse) - 1
    beatTick(beat)
  }
  function beatTick(beat: number) {
    const i = Math.floor(beat / pulse)
    if (i === lastClick.current) return
    lastClick.current = i
    setLight(i % count)
    if (metronome && sound && (beat - i * pulse) * quarter < 80) tick(i % count === 0, 0)
  }
  function press(n: number) {
    const j = judge.current
    return j?.press(n, (position() - j.origin) * j.quarter)
  }
  // Skip the silent part's attacks without shortening the rests between our own.
  const { next, endBeat } = useMemo(() => {
    const next = Array<number>(frames.length + 1)
    next[frames.length] = frames.length
    let endBeat = 0
    for (let i = frames.length - 1; i >= 0; i--) {
      const attacks = timeline[i].filter((s) => s.frame === i)
      next[i] = attacks.length ? i : next[i + 1]
      for (const s of attacks) endBeat = Math.max(endBeat, s.until)
    }
    return { next, endBeat }
  }, [frames, timeline])
  const [speed, setSpeed] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [keys, setKeys] = useState<number[]>([])
  const active = useRef(false)
  const voices = useRef(new Map<number, () => void>())
  const clock = useRef({ time: 0, beat: 0, quarter: 60000 / tempo, index: 0, first: 0 })
  const timer = useRef(0)
  const quarter = 60000 / (tempo * speed)
  const position = () => {
    const c = clock.current
    return c.beat + (performance.now() - c.time) / c.quarter
  }
  function clear() {
    clearInterval(timer.current)
    for (const release of voices.current.values()) release()
    voices.current.clear()
    active.current = false
    judge.current = null
  }
  function stop() {
    clear()
    setPlaying(false)
    setKeys([])
  }
  useEffect(() => clear, [])
  useLayoutEffect(() => {
    const c = clock.current
    // Re-anchor the clock at the current fraction of the note on live speed changes.
    if (active.current) {
      c.beat = position()
      c.time = performance.now()
    }
    c.quarter = quarter
    judge.current?.retime(quarter)
  }, [quarter])
  function strike(i: number) {
    const c = clock.current
    c.index = i
    locate(i)
    for (const s of timeline[i]) {
      if (s.frame !== i) continue
      voices.current.get(s.note)?.()
      voices.current.set(s.note, sound ? soundNote(s.note, timeline[i].length) : () => {})
    }
    setKeys([...voices.current.keys()])
  }
  function pump() {
    if (!active.current) return
    const c = clock.current
    const beat = position()
    const last = range?.[1] ?? frames.length - 1
    const edge = range?.[2] ?? endBeat
    const following = next[c.index + 1]
    const j = judge.current
    if (j) j.expire(beat >= edge ? Infinity : (beat - j.origin) * j.quarter)
    if (beat >= edge) {
      if (!range) {
        stop()
        locate(frames.length)
        completed()
        return
      }
      for (const release of voices.current.values()) release()
      voices.current.clear()
      c.time = performance.now()
      c.first = next[range[0]]
      c.beat = frames[range[0]].beat
      c.index = range[0] - 1
      round(c.first, c.beat)
      setKeys([])
      locate(c.first)
      if (c.first <= last && frames[c.first].beat <= c.beat) strike(c.first)
      return
    }
    beatTick(beat)
    let changed = false
    for (const s of timeline[c.index] ?? []) {
      // Leave a brief visible lift before another attack, even for legato repeats.
      const nextBeat = following <= last ? frames[following].beat : edge
      const lift = s.until === nextBeat ? Math.min(75 / c.quarter, (s.until - s.from) * 0.18) : 0
      if (beat < s.until - lift || !voices.current.has(s.note)) continue
      voices.current.get(s.note)?.()
      voices.current.delete(s.note)
      changed = true
    }
    if (changed) setKeys([...voices.current.keys()])
    if (following <= last && beat >= frames[following].beat) strike(following)
  }
  const run = useRef(pump)
  run.current = pump
  function start(i: number) {
    clear()
    clock.current = { time: performance.now(), beat: frames[i].beat, index: i, first: i, quarter }
    active.current = true
    round(i, frames[i].beat)
    setPlaying(true)
    strike(i)
    timer.current = window.setInterval(() => run.current(), 12)
  }
  return {
    light,
    count,
    press,
    playing,
    active,
    start,
    stop,
    speed,
    setSpeed,
    keys,
    quarter,
    position,
    first: clock.current.first,
  }
}
