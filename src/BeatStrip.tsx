import { name } from './score'
import type { useRhythm } from './useRhythm'
export function BeatStrip({
  view,
  again,
  close,
}: {
  view: ReturnType<typeof useRhythm>['view']
  again: () => void
  close: () => void
}) {
  const { active, lead, count, beat, feedback: f, totals: t, round } = view
  const total = t.准拍 + t.抢拍 + t.拖拍 + t.漏音
  const message = f
    ? f.mark +
      '  ' +
      name(f.note) +
      (['错音', '漏音'].includes(f.mark) ? '' : ' · ' + (f.ms > 0 ? '+' : '') + f.ms + ' ms')
    : '跟着节拍弹奏'
  return (
    <div className="beatstrip" role="status">
      {active ? (
        <>
          <div className="beatlights" aria-label={'第 ' + (beat + 1) + ' 拍'}>
            {Array.from({ length: count }, (_, i) => (
              <i key={i} className={i === beat ? 'lit' : ''}>
                {i + 1}
              </i>
            ))}
          </div>
          <strong className={!lead && f && f.mark !== '准拍' ? 'late' : ''}>
            {lead ? '预备 · ' + (count - beat) : message}
          </strong>
        </>
      ) : (
        <strong>
          {round > 1 ? '第 ' + round + ' 轮 · ' : ''}准拍率{' '}
          {total ? Math.round((t.准拍 * 100) / total) + '%' : '—'}
        </strong>
      )}
      <div className="stats">
        {Object.entries(t).map(([key, n]) => (
          <span key={key}>
            {key} <b>{n}</b>
          </span>
        ))}
      </div>
      {!active && (
        <>
          <button onClick={again}>再练一次</button>
          <button onClick={close} aria-label="关闭成绩">
            ×
          </button>
        </>
      )}
    </div>
  )
}
