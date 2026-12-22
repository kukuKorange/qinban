import { useEffect, useRef, useState } from 'react'
import { Sparkles, Repeat, ChevronRight } from 'lucide-react'
import type { PracticeLog, Report, Metrics } from './coach'
import { timeLabel } from './Recorder'
import { name } from './score'
import { requestCoach } from './coachApi'

function drill(report: Report) {
  const s = report.summary
  const m = s.bars[0]
  const pace = Math.max(3.75, Math.round(Math.min(s.bpm, s.measuredBpm || s.bpm) * 0.8))
  if (m.wrong || m.missed)
    return (
      '先对照简谱慢弹第 ' + m.bar + ' 小节，连续两遍没有错键后，再用「节奏」按 ' + pace + ' BPM 练一次。'
    )
  if (m.early || m.late || m.pauses)
    return (
      '用 ' +
      pace +
      ' BPM 数拍，先拍手打出第 ' +
      m.bar +
      ' 小节的节奏，再上琴弹两遍。注意换音前有没有停顿。'
    )
  if ((m.meanSpreadMs ?? 0) > 70)
    return (
      '如果第 ' +
      m.bar +
      ' 小节的和弦需要齐奏，先把手指贴在键面，听到拍点一起按下。连续试三次，听能否合成一次起音。'
    )
  if (m.short || m.long)
    return '选第 ' + m.bar + ' 小节，按时长条练两遍，边数拍边松键。断奏和乐句收尾可按原谱处理。'
  if ((m.velocitySD ?? 0) > 12)
    return (
      '把第 ' +
      m.bar +
      ' 小节先用均匀的中等力度弹两遍，再恢复原来的强弱，听一听重音是否落在你想强调的位置。'
    )
  return '用「节奏」连续练两遍第 ' + m.bar + ' 小节，比较两次的起音和松键。一次只调整一项。'
}
function details(m: Metrics) {
  const parts: string[] = []
  if (m.wrong) parts.push('错键 ' + m.wrong)
  if (m.missed) parts.push('漏音 ' + m.missed)
  if (m.early) parts.push('抢拍 ' + m.early)
  if (m.late) parts.push('拖拍 ' + m.late)
  if (m.pauses) parts.push('停顿 ' + m.pauses)
  if (m.short) parts.push('偏短 ' + m.short)
  if (m.long) parts.push('偏长 ' + m.long)
  if (m.meanSpreadMs !== null) parts.push('和弦间隔 ' + m.meanSpreadMs + ' ms')
  return parts.join(' · ') || '匹配 ' + m.matched + ' 音'
}
export function CoachPanel({
  report,
  log,
  paired,
  practice,
  automatic,
  setAutomatic,
  requestOnOpen,
  start,
  remove,
  sameSong,
}: {
  report: Report | null
  log: PracticeLog
  paired: boolean
  automatic: boolean
  setAutomatic: (value: boolean) => void
  requestOnOpen: boolean
  start: () => void
  remove: () => void
  sameSong: boolean
  practice: (bar: number) => void
}) {
  const [configured, setConfigured] = useState<boolean>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [advice, setAdvice] = useState(report ? log.advice : undefined)
  const requested = useRef(false)
  const [limit, setLimit] = useState(40)
  useEffect(() => {
    if (!paired) return
    let active = true
    requestCoach().then((r) => {
      if (active) {
        setConfigured(r.configured)
        setMessage(r.error || '')
      }
    })
    return () => {
      active = false
    }
  }, [paired])
  async function review() {
    if (!report || busy) return
    setBusy(true)
    setMessage('')
    const version = log.revision
    const r = await requestCoach(report.summary)
    if (r.text) {
      log.remember(version, r.text)
      setAdvice(r.text)
    }
    if (r.configured !== undefined) setConfigured(r.configured)
    setMessage(r.error || '')
    setBusy(false)
  }
  const s = report?.summary,
    m = s?.overall
  const ready = !!m && m.matched + m.wrong > 0
  useEffect(() => {
    if (requestOnOpen && configured && ready && !requested.current && !advice) {
      requested.current = true
      void review()
    }
  }, [configured, requestOnOpen, ready, advice])
  return (
    <div className="coach">
      <div className="review-body">
        {report && s && m && ready ? (
          <>
            <div className="take-title">
              {report.title} · {{ left: '左手', right: '右手', both: '双手' }[report.hand]} ·{' '}
              {report.source} · {s.minBpm === s.maxBpm ? s.bpm : s.minBpm + ' – ' + s.maxBpm} BPM
            </div>
            <div className="coach-grid">
              <div>
                <small>匹配音 / 错键</small>
                <b>
                  {m.matched} / {m.wrong}
                </b>
              </div>
              <div>
                <small>{s.timed ? '起音平均偏差' : '估算速度'}</small>
                <b>
                  {s.timed
                    ? m.meanAbsMs === null
                      ? '—'
                      : m.meanAbsMs + ' ms'
                    : s.measuredBpm
                      ? s.measuredBpm + ' BPM'
                      : '样本不足'}
                </b>
              </div>
              <div>
                <small>MIDI 力度范围</small>
                <b>{m.midi ? m.softest + ' – ' + m.loudest : '无数据'}</b>
              </div>
              <div>
                <small>按键偏短 / 偏长</small>
                <b>{m.releases ? m.short + ' / ' + m.long : '无数据'}</b>
              </div>
            </div>
            {s.timed ? (
              <p>
                准拍 {m.onBeat} · 抢拍 {m.early} · 拖拍 {m.late} · 漏音 {m.missed}
                。起音偏差包含设备与网络延迟。
              </p>
            ) : (
              <p>
                跟弹会等你弹对。
                {s.measuredBpm
                  ? '按谱面拍距折算，有 ' + m.pauses + ' 次间隔超过中位数的 1.5 倍。'
                  : '至少弹四组不同起音位置，才能估算速度和时值。'}
                要判断抢拍和拖拍，请用「节奏」。
              </p>
            )}
            <p>
              {!m.midi
                ? '触屏按键没有真实力度，需用电子琴匹配目标音。'
                : m.softest === m.loudest
                  ? '力度样本单一，暂时无法判断强弱控制。'
                  : '有效力度 ' +
                    m.midi +
                    ' 个音，平均 ' +
                    m.meanVelocity +
                    '。' +
                    (m.leftVelocity !== null && m.rightVelocity !== null
                      ? '左手平均 ' + m.leftVelocity + '，右手平均 ' + m.rightVelocity + '。'
                      : '')}
              {m.releases ? '已记录 ' + m.releases + ' 次松键，时值按目标的 88% 至 112% 作参考。' : ''}
            </p>
            <div className="drill">
              <strong>本地练习建议</strong>
              {drill(report)}
            </div>
            <h3>{sameSong ? '点小节循环复练' : '重点小节 · 切回对应曲目和声部可复练'}</h3>
            {s.bars.map((b) => (
              <button
                className="coach-bar"
                key={b.bar}
                disabled={!sameSong}
                onClick={() => practice(b.bar)}
              >
                <Repeat size={15} />
                <strong>第 {b.bar} 小节</strong>
                <span>{details(b)}</span>
                {sameSong && <ChevronRight size={15} />}
              </button>
            ))}
          </>
        ) : (
          <div className="coach-empty">
            <strong>{report ? '这段录制没有可评的目标音' : '先录一段你的演奏'}</strong>
            <p>
              点「开始录制」，选择跟弹、节奏或示范。弹完后松开琴键，点「停止录制」或暂停示范，即可查看结果。
            </p>
            <p>只记录你按下的琴键，不录音。示范音和自动伴奏不计入成绩。</p>
            <button className="record" onClick={start}>
              <i />
              开始录制
            </button>
          </div>
        )}
      </div>
      <div className="review-side">
        <div className="coach-advice">
          <h3>
            <Sparkles /> 钢琴老师 <small>DeepSeek Flash</small>
          </h3>
          {advice ? (
            <div className="teacher-text">{advice}</div>
          ) : (
            <>
              {!paired ? (
                <p>连接 Mac 版琴伴后，可请 AI 老师给出练习建议。</p>
              ) : configured === false ? (
                <p>请在 Mac 版琴伴顶部点「AI 老师」，保存 DeepSeek API Key 后再检查配置。</p>
              ) : (
                <p>
                  Mac 仅在你请求点评时发送本段统计到 DeepSeek，可能产生 API
                  费用。曲名、曲谱和录音不会发送。
                </p>
              )}
              {message && (
                <p className="warn" role="alert">
                  {message}
                </p>
              )}
              {paired &&
                (configured === true ? (
                  <button className="import" disabled={!ready || busy} onClick={review}>
                    {busy ? '老师正在分析…' : '生成 AI 点评'}
                  </button>
                ) : (
                  <button
                    className="import"
                    onClick={async () => {
                      const r = await requestCoach()
                      setConfigured(r.configured)
                      setMessage(r.error || '')
                    }}
                  >
                    检查配置
                  </button>
                ))}
            </>
          )}
          {paired && configured && (
            <label className="auto-review">
              <input
                type="checkbox"
                checked={automatic}
                onChange={(e) => setAutomatic(e.target.checked)}
              />
              <span>
                停止后自动点评<small>本页有效，每段会调用一次付费接口</small>
              </span>
            </label>
          )}
        </div>
        {report && (
          <>
            {report.keys.some((k) => k.velocity !== undefined) && (
              <div className="dynamics">
                <div>
                  触键力度 <small>最近 {Math.min(48, report.keys.length)} 键</small>
                </div>
                <div className="histogram" aria-label="按键力度变化">
                  {report.keys.slice(-48).map((k, i) => (
                    <i
                      key={i}
                      title={name(k.note) + ' · ' + (k.velocity ?? '触屏')}
                      style={{ height: ((k.velocity ?? 0) / 127) * 100 + '%' }}
                      className={k.mark === '错音' ? 'error' : ''}
                    />
                  ))}
                </div>
              </div>
            )}
            <details className="key-history">
              <summary>
                按键记录 · {report.keys.length} 键 · {timeLabel(report.duration)}
              </summary>
              <div className="key-table">
                <div>
                  <span>起音</span>
                  <span>琴键</span>
                  <span>力度</span>
                  <span>按住</span>
                  <span>判定</span>
                </div>
                {report.keys.slice(0, limit).map((k, i) => (
                  <div key={i}>
                    <span>{(k.at / 1000).toFixed(2)}s</span>
                    <b>{name(k.note)}</b>
                    <span>{k.velocity ?? '触屏'}</span>
                    <span>{k.up === undefined ? '—' : k.up - k.at + 'ms'}</span>
                    <span>
                      {k.offset == null ? (k.mark ?? '—') : (k.offset > 0 ? '+' : '') + k.offset + 'ms'}
                    </span>
                  </div>
                ))}
                {limit < report.keys.length && (
                  <button onClick={() => setLimit(limit + 40)}>显示更多</button>
                )}
              </div>
            </details>
            <div className="storage-note">
              {log.saved ? '本机仅保留最近一段' : '无法保存到本机，仅本页可见'}
              <button
                onClick={() => {
                  if (confirm('删除这段按键记录和点评？')) {
                    remove()
                    setAdvice(undefined)
                  }
                }}
              >
                删除记录
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
