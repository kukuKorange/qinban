import type { PracticeLog } from './coach'
import { useRef, useState, useEffect, useLayoutEffect } from 'react'
import { RhythmJudge, grid, totals, type Feedback, type Totals } from './rhythm'
import { clockMs, play, silence, tick, unlock } from './link'
import { type Song, type Hand } from './score'
type View = {
  active: boolean
  beat: number
  count: number
  lead: boolean
  feedback: Feedback | null
  totals: Totals
  round: number
  finished: boolean
}
const initial: View = {
  active: false,
  beat: 0,
  count: 4,
  lead: false,
  feedback: null,
  totals: totals(),
  round: 1,
  finished: false,
}
export function useRhythm(log: PracticeLog, effectiveBpm: number) {
  const [view, set] = useState<View>(initial)
  const active = useRef(false),
    session = useRef(0),
    timer = useRef(0)
  const judge = useRef<RhythmJudge | null>(null),
    zero = useRef(0)
  const first = useRef(0)
  const muted = useRef(false)
  const changeRate = useRef<((quarter: number) => void) | null>(null)
  useLayoutEffect(() => {
    changeRate.current?.(60000 / effectiveBpm)
  }, [effectiveBpm])
  function cancel() {
    changeRate.current = null
    session.current++
    clearInterval(timer.current)
    if (active.current) silence()
    active.current = false
    judge.current = null
  }
  function reset() {
    cancel()
    set(initial)
  }
  function finish() {
    const score = judge.current
    cancel()
    set((old) => ({
      ...old,
      active: false,
      finished: !!score,
      lead: false,
      feedback: null,
      totals: score ? { ...score.totals } : old.totals,
    }))
  }
  useEffect(() => cancel, [])
  function position() {
    return judge.current?.position(clockMs() - zero.current) ?? -Infinity
  }
  function hit(frame: number, note: number) {
    return judge.current?.hits.get(frame * 128 + note)
  }
  function release(n: number) {
    judge.current?.release(n, clockMs() - zero.current)
  }
  function press(n: number) {
    const j = judge.current
    if (!j) return
    const feedback = j.press(n, clockMs() - zero.current)
    if (feedback) set((old) => ({ ...old, feedback, totals: { ...j.totals } }))
    return feedback
  }
  async function begin(
    song: Song,
    hand: Hand,
    index: number,
    end: number,
    bpm: number,
    repeat: boolean,
    locate: (i: number) => void,
    completed: () => void,
    loopEnd?: number,
  ) {
    reset()
    active.current = true
    const id = session.current
    const g = grid(song, index, end, bpm, loopEnd)
    set({ ...initial, active: true, count: g.pulses, lead: true })
    first.current = g.first
    locate(g.first)
    await unlock()
    if (session.current !== id) return
    const make = () => {
      log.round()
      const judge = new RhythmJudge(song, hand, g.first, end, g.origin, g.quarter)
      judge.onMiss = (frame) => log.miss(frame)
      return judge
    }
    let j = make(),
      round = 1
    judge.current = j
    zero.current = clockMs() + g.lead + 105
    changeRate.current = (quarter) => {
      const at = clockMs()
      const scale = quarter / g.quarter
      zero.current = at - (at - zero.current) * scale
      g.quarter = quarter
      g.pulse *= scale
      g.length *= scale
      j.retime(quarter)
    }
    let click = -g.pulses,
      lastBeat = -g.pulses - 1,
      cursor = g.first - 1
    function pump() {
      if (session.current !== id) return
      let now = clockMs() - zero.current
      if (now >= g.length + (repeat ? 0 : j.window)) {
        j.expire(Infinity)
        if (!repeat) {
          finish()
          completed()
          return
        }
        zero.current += g.length
        now -= g.length
        round++
        j = make()
        judge.current = j
        cursor = g.first - 1
        click -= g.bars * g.pulses
        lastBeat = -1
        set((old) => ({ ...old, round, feedback: null, totals: totals() }))
      }
      while (click < g.bars * g.pulses + (repeat ? 1 : 0) && click * g.pulse <= now + 28) {
        if (!muted.current && click * g.pulse >= now - 40)
          tick(click % g.pulses === 0, click * g.pulse - now)
        click++
      }
      const beat = Math.min(g.bars * g.pulses - 1, Math.floor(now / g.pulse))
      if (beat !== lastBeat && beat >= -g.pulses) {
        lastBeat = beat
        set((old) => ({ ...old, lead: beat < 0, beat: (beat + g.pulses) % g.pulses }))
      }
      let changed = false
      while (cursor < end && (song.frames[cursor + 1].beat - g.origin) * g.quarter <= now) {
        cursor++
        changed = true
      }
      if (changed) {
        locate(cursor)
        const f = song.frames[cursor]
        if (hand !== 'both' && !muted.current)
          for (const n of f[hand === 'left' ? 'right' : 'left'])
            play([n], Math.min(12, ((f.lengths?.[n] ?? f.duration) * g.quarter) / 1000))
      }
      const missed = j.expire(now)
      if (missed) set((old) => ({ ...old, feedback: missed, totals: { ...j.totals } }))
    }
    timer.current = window.setInterval(pump, 16)
    pump()
  }
  return { view, first, active, reset, finish, press, release, position, hit, begin, muted }
}
