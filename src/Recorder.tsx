import { useEffect, useState } from 'react'
import { Sparkles, Square } from 'lucide-react'
import type { PracticeLog } from './coach'

export function timeLabel(ms: number) {
  const n = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0')).join(':')
}

function Counter({ log }: { log: PracticeLog }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => tick((x) => x + 1), 250)
    return () => clearInterval(timer)
  }, [])
  return (
    <span className="counter">
      {timeLabel(performance.now() - log.started)}
      <small> · {log.count} 键</small>
    </span>
  )
}
export function Recorder({
  log,
  active,
  start,
  stop,
  open,
  automatic,
}: {
  log: PracticeLog
  active: boolean
  start: () => void
  stop: () => void
  open: () => void
  automatic: boolean
}) {
  return (
    <div className="recorder">
      {active && <Counter log={log} />}
      <button
        className={'record' + (active ? ' live' : '')}
        onClick={active ? stop : start}
        aria-pressed={active}
      >
        {active ? <Square fill="currentColor" /> : <i />}
        {active ? '停止录制' : '开始录制'}
      </button>
      <button className="coach-open" onClick={open}>
        <Sparkles /> {active && automatic ? '停止并点评' : 'AI 点评'}
      </button>
    </div>
  )
}
