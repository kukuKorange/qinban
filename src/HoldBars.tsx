import { useEffect, useReducer } from 'react'
import { name } from './score'
import { progress, type Hit, type Span } from './duration'

export function HoldBars({
  notes,
  limit,
  position,
  hit,
  demo,
  quarter,
}: {
  notes: Span[]
  limit: number
  position: () => number
  hit: (frame: number, note: number) => Hit | undefined
  demo: boolean
  quarter: number
}) {
  // Only animate this strip. The keyboard and the 3D hands need no per-tick React updates.
  const [, update] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    const id = window.setInterval(update, 32)
    return () => clearInterval(id)
  }, [])
  const beat = position()
  return (
    <div className="holds" aria-label="按键时长">
      {!notes.length && <span>休息 · 等待下一音</span>}
      {notes.map((item) => {
        const s = item.until > limit ? { ...item, until: limit } : item
        const { actual, target, status } = progress(s, beat, hit(s.frame, s.note), demo)
        const seconds = (((s.until - s.from) * quarter) / 1000).toFixed(2)
        return (
          <div key={s.note} className={'hold ' + (s.left ? 'bass' : '')} data-state={status}>
            <b>{name(s.note)}</b>
            <div
              className="rail"
              role="progressbar"
              aria-label={name(s.note) + ' 按键时长'}
              aria-valuenow={Math.round(actual * 100)}
              aria-valuetext={status + ' · 目标 ' + seconds + ' 秒'}
            >
              <i style={{ transform: 'scaleX(' + actual + ')' }} />
              <em style={{ left: target * 100 + '%' }} />
            </div>
            <span>
              {status} · {seconds} 秒
            </span>
          </div>
        )
      })}
    </div>
  )
}
