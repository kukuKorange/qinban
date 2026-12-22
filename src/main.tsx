import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Metronome,
  Piano,
  AudioLines,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Hand as HandIcon,
  Import,
  Music2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  Plus,
  Minus,
  TabletSmartphone,
} from 'lucide-react'
import { black, books, degree, Gate, name, nextTarget, required, type Hand, type Song } from './score'
import { subscribe, unlock, play, silence, forgetPairing } from './link'
import { Keyboard, type KeyFeedback } from './Keyboard'
import { Hands } from './Hands'
import { planHand, pose, type Pose } from './fingering'
import { useRhythm } from './useRhythm'
import { HoldBars } from './HoldBars'
import { spans } from './duration'
import { useDemo } from './useDemo'
import { PracticeLog, type Report } from './coach'
import { Recorder } from './Recorder'
import { CoachPanel } from './CoachPanel'
import { BeatStrip } from './BeatStrip'
import { practiceLibrary } from './library'
import './style.css'
import './studio.css'

const list = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const choices = [
  ['left', '左手'],
  ['both', '双手'],
  ['right', '右手'],
] as const
const titles = { coach: 'AI 点评', library: '我的曲库', settings: '练习设置', link: '连接电子琴' }
function App() {
  const [pairing, setPairing] = useState<{ token: string; saved: boolean } | null>(null)
  const [local, setLocal] = useState<Song[]>([])
  const [libraryStatus, setLibraryStatus] = useState('')
  useEffect(() => {
    if (!pairing) {
      setLocal([])
      setLibraryStatus('')
      return
    }
    const controller = new AbortController()
    setLibraryStatus('正在从 Mac 加载曲库…')
    practiceLibrary(pairing.token, controller.signal)
      .then(({ songs, failed }) => {
        if (controller.signal.aborted) return
        setLocal(songs)
        setLibraryStatus(failed ? '有 ' + failed + ' 首曲子无法读取，请检查文件。' : '')
      })
      .catch(() => {
        if (!controller.signal.aborted) setLibraryStatus('未能读取 Mac 曲库，请检查网络后刷新网页。')
      })
    return () => controller.abort()
  }, [pairing])
  const [log] = useState(() => new PracticeLog())
  const [report, setReport] = useState<Report | null>(null)
  const [recording, setRecording] = useState(false)
  const [autoReview, setAutoReview] = useState(false)
  const [requestOnOpen, setRequestOnOpen] = useState(false)
  const [clickDemo, setClickDemo] = useState(false)
  const [numbers, setNumbers] = useState(true)
  const [songs, setSongs] = useState(books),
    [song, setSong] = useState(books[0])
  const [mode, setMode] = useState<Hand>('both'),
    [index, setIndex] = useState(0)
  const [tempo, setTempo] = useState(song.bpm),
    [hands, setHands] = useState(true),
    [sound, setSound] = useState(true)
  const [repeat, setRepeat] = useState(false),
    [panel, setPanel] = useState<keyof typeof titles | null>(null)
  const [error, setError] = useState(''),
    [connection, setConnection] = useState('正在连接'),
    [velocity, setVelocity] = useState(0)
  // Keep the completed position long enough for a visible keystroke. Input
  // validation advances immediately, independently of this rendering delay.
  const [contact, setContact] = useState<{ frame: number; notes: number[] } | null>(null)
  const contactTimer = useRef(0)
  const keyFeedback = useRef<KeyFeedback>(null)
  const [roundTrip, setRoundTrip] = useState<number | null>(null)
  const [held, setHeld] = useState<number[]>([]),
    [keyboard, setKeyboard] = useState(0)
  const [section, setSection] = useState<[number, number] | null>(null)
  const gate = useRef(new Gate()).current
  const backing = useRef<number[]>([])
  function stopBacking() {
    for (const id of backing.current) clearTimeout(id)
    backing.current = []
  }
  const current = useRef(0)
  const frames = song.frames,
    last = frames.length - 1
  const done = index > last,
    now = frames[Math.min(index, last)],
    target = done ? [] : required(now, mode)
  const total = Math.floor(frames[last].beat / song.beats) + 1,
    bar = Math.floor(now.beat / song.beats)
  const range = section ?? [1, total]
  const start = Math.max(
    0,
    frames.findIndex((f) => f.beat >= (range[0] - 1) * song.beats),
  )
  const end = frames.findLastIndex((f) => f.beat < range[1] * song.beats)
  const emptyRange = end < start || frames[start].beat < (range[0] - 1) * song.beats
  const timeline = useMemo(() => spans(frames, mode), [frames, mode])
  const emptyHand = repeat && nextTarget(frames, mode, start, end) > end
  const playback = useDemo(
    song,
    mode,
    log,
    clickDemo,
    timeline,
    tempo,
    sound,
    repeat ? [start, end, range[1] * song.beats] : null,
    (i) => {
      gate.seek()
      current.current = i
      setIndex(i)
    },
    () => finishRecording(true),
  )
  const effectiveBpm = tempo * playback.speed
  const rhythm = useRhythm(log, effectiveBpm)
  const timed = rhythm.view.active
  useEffect(() => {
    log.rate(log.source === '跟弹' ? tempo : effectiveBpm)
  }, [tempo, effectiveBpm, log])
  const { playing: demo, active: demoRef } = playback
  const plans = useMemo(
    () => ({ left: planHand(frames, 'left'), right: planHand(frames, 'right') }),
    [frames],
  )
  rhythm.muted.current = !sound
  const online = connection === 'GENERAL Piano'
  function release() {
    for (const n of gate.held) keyFeedback.current?.paint(n, false)
    gate.clear()
    setHeld([])
    setVelocity(0)
  }
  function stop() {
    rhythm.reset()
    playback.stop()
    stopBacking()
    clearTimeout(contactTimer.current)
    setContact(null)
    silence()
  }
  function seek(n: number) {
    finishRecording(false)
    stop()
    gate.seek()
    current.current = n
    setIndex(n)
  }
  function input(n: number, v: number, touch = false) {
    keyFeedback.current?.paint(n, v > 0)
    const i = current.current,
      f = frames[i]
    const need = f && !panel && !document.hidden && !demoRef.current ? required(f, mode) : []
    if (v) {
      setVelocity(v)
      if (touch && sound && !demoRef.current) play([n], 0.55)
    }
    const at = performance.now()
    const fresh = v > 0 && !gate.held.has(n)
    const beat = demoRef.current
      ? playback.position()
      : rhythm.active.current
        ? rhythm.position()
        : undefined
    if (fresh && !panel && !document.hidden) log.key(n, v, touch, at)
    if (!v) log.release(n, at, beat)
    if (demoRef.current || rhythm.active.current) {
      if (fresh) {
        const feedback = demoRef.current ? playback.press(n) : rhythm.press(n)
        if (feedback) {
          const frame = feedback.frame ?? Math.min(i, last)
          const span = timeline[frame].find((s) => s.frame === frame && s.note === n)
          log.press(frame, n, at, feedback, span && span.until - span.from, beat)
        }
      }
      if (!v) rhythm.release(n)
      gate.push(n, v > 0, [])
      setHeld([...gate.held].sort((a, b) => a - b))
      return
    }
    if (fresh && need.length) {
      const span = timeline[i].find((s) => s.frame === i && s.note === n)
      log.press(i, n, at, need.includes(n) ? '跟弹' : '错音', span && span.until - span.from)
    }
    const ok = gate.push(n, v > 0, need)
    setHeld([...gate.held].sort((a, b) => a - b))
    if (!ok) {
      if (!v && i > last && !gate.held.size && log.active) finishRecording(true)
      return
    }
    log.completeGroup()
    clearTimeout(contactTimer.current)
    setContact({ frame: i, notes: need })
    contactTimer.current = window.setTimeout(() => setContact(null), 55)
    // Commit the next target synchronously. Even a second MIDI event in
    // the very same batch must be checked against that target.
    const limit = repeat ? end : last
    const next = nextTarget(frames, mode, i + 1, limit)
    const destination = repeat && next > limit ? nextTarget(frames, mode, start, end) : next
    current.current = destination
    setIndex(destination)
    stopBacking()
    if (sound && mode !== 'both') {
      const other = mode === 'left' ? 'right' : 'left'
      for (let j = i; j < Math.min(next, limit + 1); j++) {
        const cue = frames[j]
        if (!cue[other].length) continue
        const trigger = () => play(cue[other], Math.min(2, (60 * cue.duration) / tempo))
        if (j === i) trigger()
        else backing.current.push(window.setTimeout(trigger, ((cue.beat - f.beat) * 60000) / tempo))
      }
    }
  }
  const incoming = useRef(input)
  const pauseRef = useRef(() => {})
  pauseRef.current = () => {
    finishRecording(false)
    pauseAtTarget()
  }
  useEffect(() => {
    const cancel = subscribe(
      setConnection,
      (n, v) => incoming.current(n, v),
      () => {
        release()
        pauseRef.current()
      },
      setRoundTrip,
      setPairing,
    )
    const hide = () => {
      if (document.hidden) {
        pauseRef.current()
        release()
      }
    }
    const newLink = () => {
      if (location.hash) location.reload()
    }
    window.addEventListener('hashchange', newLink)
    document.addEventListener('visibilitychange', hide)
    return () => {
      cancel()
      stop()
      window.removeEventListener('hashchange', newLink)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  const loading = useRef<HTMLInputElement>(null)
  function select(s: Song) {
    seek(0)
    setSong(s)
    setTempo(s.bpm)
    setSection(null)
    setMode('both')
    setPanel(null)
    setRepeat(false)
    release()
    setError('')
  }
  async function load(file: File) {
    try {
      const { loadSong } = await import('./import')
      const s = await loadSong(file)
      setSongs((a) => [s, ...a])
      select(s)
    } catch (e) {
      setError(e instanceof Error ? '无法导入：' + e.message : '文件无法读取')
    }
  }
  function switchHand(h: Hand) {
    const first = frames.findIndex((f) => required(f, h).length)
    if (first < 0) return
    setMode(h)
    seek(first)
    setRepeat(false)
    setSection(null)
  }
  function startRecording() {
    if (done || rhythm.view.finished) go(repeat ? start : 0)
    const source = demoRef.current ? '示范' : rhythm.active.current ? '节奏' : '跟弹'
    const pos = demoRef.current
      ? playback.position()
      : rhythm.active.current
        ? rhythm.position()
        : -Infinity
    log.begin(song, mode, source === '跟弹' ? tempo : effectiveBpm, source, pos)
    setRecording(true)
    setPanel(null)
  }
  function finishRecording(open: boolean) {
    if (!log.active) return
    const result = log.finish()
    setRecording(false)
    setReport(result)
    if (open) {
      setRequestOnOpen(autoReview && !!result)
      setPanel('coach')
    }
  }
  function stopRecording() {
    finishRecording(true)
    pauseAtTarget()
  }
  // Recording can be armed before selecting playback. Never mix two timing
  // models in one review or replace a take when the user switches modes.
  function enterMode(source: '示范' | '节奏') {
    if (!log.active) return true
    if (log.count) {
      stopRecording()
      return false
    }
    log.begin(song, mode, effectiveBpm, source)
    return true
  }
  function pauseAtTarget() {
    stopBacking()
    silence()
    if (rhythm.active.current) {
      endRhythm()
      return
    }
    if (!demoRef.current) return
    const next = nextTarget(frames, mode, current.current, repeat ? end : last)
    seek(repeat && next > last ? nextTarget(frames, mode, start, end) : next)
  }
  const rhythmOrigin = useRef(0)
  function beginRhythm(again = false) {
    if (!enterMode('节奏')) return
    const first = repeat ? start : again ? rhythmOrigin.current : done ? 0 : index
    rhythmOrigin.current = first
    stop()
    release()
    setBad(null)
    void rhythm.begin(
      song,
      mode,
      first,
      repeat ? end : last,
      effectiveBpm,
      repeat,
      (i) => {
        current.current = i
        setIndex(i)
      },
      () => {
        gate.seek()
        current.current = last + 1
        setIndex(last + 1)
        finishRecording(true)
      },
      repeat ? range[1] * song.beats : undefined,
    )
  }
  function endRhythm() {
    finishRecording(true)
    rhythm.finish()
    gate.seek()
    const j = nextTarget(frames, mode, current.current, repeat ? end : last)
    current.current = j
    setIndex(j)
  }
  function follow() {
    unlock()
    if (log.active && (timed || demo)) {
      stopRecording()
      return
    }
    if (timed) {
      endRhythm()
      rhythm.reset()
      return
    }
    if (rhythm.view.finished) {
      rhythm.reset()
      go(index > last ? rhythmOrigin.current : index)
      return
    }
    if (done) {
      go(repeat ? start : 0)
      return
    }
    if (demoRef.current) pauseAtTarget()
  }
  function toggle() {
    unlock()
    setBad(null)
    if (demo) {
      stopRecording()
      return
    }
    if (!enterMode('示范')) return
    rhythm.reset()
    stopBacking()
    silence()
    const first = repeat ? start : 0
    const limit = repeat ? end : last
    const from = done || index > limit || index < first ? first : index
    const next = nextTarget(frames, mode, from, limit)
    const entry = next > limit ? nextTarget(frames, mode, first, limit) : next
    if (entry <= limit) playback.start(entry)
  }
  function go(n: number) {
    const j = Math.max(0, Math.min(last, n))
    if (repeat && (j < start || j > end)) setRepeat(false)
    const inside = repeat && j >= start && j <= end
    const next = nextTarget(frames, mode, j, inside ? end : last)
    seek(inside && next > last ? nextTarget(frames, mode, start, end) : next)
  }
  function show(p: keyof typeof titles) {
    if (p === 'coach' && log.active) {
      stopRecording()
      return
    }
    finishRecording(false)
    pauseAtTarget()
    if (p === 'coach') {
      setRequestOnOpen(false)
      setReport(log.report())
    }
    setPanel(p)
    setError('')
  }
  const pageSize = song.author === '本地曲谱' ? song.beats * 2 : 16
  const page = Math.floor(now.beat / pageSize) * pageSize
  const shown = useMemo(
    () => frames.map((f, i) => ({ ...f, i })).filter((f) => f.beat >= page && f.beat < page + pageSize),
    [frames, page, pageSize],
  )
  const around = shown.findIndex((f) => f.i === Math.min(index, last))
  const offset = around < 0 ? 0 : Math.floor(around / 16) * 16
  const visible = shown.slice(offset, offset + 16)

  // Hold the keyboard still across wide passages. A new note must not move the keys.
  const notes = useMemo(() => {
    if (keyboard === 88) return list(21, 108)
    if (keyboard === 61) return list(36, 96)
    let low = 41,
      high = 79
    for (const frame of frames)
      for (const n of required(frame, 'both')) {
        low = Math.min(low, n)
        high = Math.max(high, n)
      }
    return list(black(low) ? low - 1 : low, black(high) ? high + 1 : high)
  }, [frames, keyboard])
  const { whites, axis } = useMemo(() => {
    const whites = notes.filter((n) => !black(n))
    const centers = new Map<number, number>()
    let i = 0
    for (const n of notes) centers.set(n, black(n) ? i : i++ + 0.5)
    return { whites, axis: (n: number) => centers.get(n)! }
  }, [notes])
  // Only the demo drives the teacher's fingers. Keep the player's MIDI and
  // touch input on a separate layer, including when both play the same key.
  const pressed = new Set(demo ? playback.keys : held)
  const below = demo ? held.filter((n) => n < notes[0]) : []
  const above = demo ? held.filter((n) => n > notes[notes.length - 1]) : []
  const contactFrame = contact && !demo ? frames[contact.frame] : null
  const displayIndex = contactFrame && contact ? contact.frame : Math.min(index, last)
  const displayed = contactFrame ?? now
  const down = contactFrame && contact ? new Set(contact.notes) : demo || timed ? pressed : gate.fresh
  const poses =
    done && !contactFrame
      ? []
      : (
          [
            ['left', -1],
            ['right', 1],
          ] as const
        )
          .map(([hand, side]) => {
            if (mode !== 'both' && hand !== mode) return null
            const assignment = plans[hand][displayIndex]
            if (assignment && assignment.notes.every((n) => notes.includes(n)))
              return pose(assignment, side, axis, down)
            if (displayed[hand].length) return null
            // Leave a resting hand visible between its attacks, without pressing
            // or numbering any future key.
            for (let j = displayIndex - 1; j >= 0 && displayed.beat - frames[j].beat <= 4; j--) {
              const a = plans[hand][j]
              if (a && a.notes.every((n) => notes.includes(n))) {
                if (demo && j >= playback.first && a.notes.some((n) => pressed.has(n)))
                  return pose(a, side, axis, down)
                const rest = pose(a, side, axis, new Set())
                return { ...rest, notes: [], fingers: [], pressed: [], blacks: [] }
              }
            }
            return null
          })
          .filter((p): p is Pose => !!p)
  const skipped =
    (!done || contactFrame) &&
    choices.some(
      ([hand]) =>
        hand !== 'both' &&
        (mode === 'both' || hand === mode) &&
        displayed[hand].length &&
        !plans[hand][displayIndex],
    )
  const hasHint =
    poses.some((p) => p.notes.length) &&
    poses.every((p) => p.notes.every((n) => displayed.fingering?.[p.side === 1 ? 'right' : 'left']?.[n]))
  const missing = target.filter((n) => !gate.fresh.has(n))
  const guide = rhythm.view.finished
    ? '本轮结束'
    : timed
      ? rhythm.view.lead
        ? '预备拍'
        : '节奏练习'
      : done
        ? '练习完成'
        : demo
          ? mode === 'left'
            ? '左手示范'
            : mode === 'right'
              ? '右手示范'
              : '双手示范'
          : missing.some((n) => pressed.has(n))
            ? '松开后重弹'
            : gate.fresh.size && missing.length < target.length
              ? '还差'
              : '弹对再继续'
  const [bad, setBad] = useState<number | null>(null)
  const badTimer = useRef(0)
  const fire = useRef(input)
  fire.current = (n, v, t) => {
    if (rhythm.active.current) {
      input(n, v, t)
      return
    }
    if (rhythm.view.finished) {
      if (!v) input(n, v, t)
      return
    }
    const f = frames[current.current]
    if (v && !panel && f && !demoRef.current && required(f, mode).includes(n)) setBad(null)
    if (
      v &&
      !panel &&
      f &&
      !demoRef.current &&
      required(f, mode).length &&
      !required(f, mode).includes(n)
    ) {
      setBad(n)
      clearTimeout(badTimer.current)
      badTimer.current = window.setTimeout(() => setBad(null), 450)
    }
    input(n, v, t)
  }
  incoming.current = (n, v) => fire.current(n, v)
  return (
    <div className="shell" onPointerDown={() => unlock()}>
      <header>
        <div className="brand">
          <span className="logo">
            <i />
            <i />
            <i />
            <i />
          </span>
          琴伴 <small>QINBAN</small>
        </div>
        <div className="tools">
          <button onClick={() => show('library')}>
            <BookOpen />
            曲库
          </button>
          <span className="divider" />
          <button className={'connection ' + (online ? 'connected' : '')} onClick={() => show('link')}>
            {online ? <Wifi /> : <TabletSmartphone />}
            {connection}
          </button>
          <button title="练习设置" onClick={() => show('settings')}>
            <SlidersHorizontal />
          </button>
        </div>
      </header>
      <main>
        <div className="titlebar">
          <div className="song-info">
            <div className="cover" aria-hidden="true">
              <svg viewBox="0 0 60 60">
                {Array.from({ length: 10 }, (_, i) => (
                  <path
                    key={i}
                    d={
                      'M-4 ' +
                      (16 + i * 3) +
                      ' C17 ' +
                      (16 + i * 3) +
                      ' 19 ' +
                      (53 - i * 3) +
                      ' 35 ' +
                      (38 - i * 2) +
                      ' S52 ' +
                      (6 + i * 4) +
                      ' 66 ' +
                      (7 + i * 4)
                    }
                  />
                ))}
              </svg>
              <Music2 />
            </div>
            <div>
              <button className="song" onClick={() => show('library')}>
                {song.title}
                <ChevronDown />
              </button>
              <div className="metadata">
                {song.author}
                <i />1 = C<i />
                {song.meter}
                <i />♩ = {tempo}
              </div>
            </div>
          </div>
          <Recorder
            active={recording}
            log={log}
            start={startRecording}
            stop={stopRecording}
            automatic={autoReview}
            open={() => show('coach')}
          />
        </div>
        <section className="sheet">
          <div className="sheet-top">
            <strong>
              <span />
              数字简谱
            </strong>
            <div className="seg">
              {choices.map(([key, title]) => (
                <button
                  key={key}
                  disabled={recording || !frames.some((f) => required(f, key).length)}
                  className={mode === key ? 'selected' : ''}
                  onClick={() => switchHand(key)}
                >
                  {title}
                </button>
              ))}
            </div>
            <div className="nav-bars">
              <button
                title="上一小节"
                disabled={recording || bar === 0}
                onClick={() => go(frames.findIndex((f) => f.beat >= (bar - 1) * song.beats))}
              >
                <ChevronLeft />
              </button>
              <span>
                第 <b>{bar + 1}</b> / {total} 小节
              </span>
              <button
                title="下一小节"
                disabled={recording || bar + 1 >= total}
                onClick={() => go(frames.findIndex((f) => f.beat >= (bar + 1) * song.beats))}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
          <div className={'score ' + (demo && mode !== 'both' ? 'solo ' + mode : '')}>
            <div className="staves">
              <span>右手</span>
              <span>左手</span>
            </div>
            {visible.map((f, j) => (
              <button
                key={f.i}
                aria-disabled={recording}
                onClick={() => {
                  if (!log.active) go(f.i)
                }}
                className={
                  'beat ' +
                  (f.i === index ? 'now ' : f.i < index ? 'past ' : '') +
                  (j && Math.floor(f.beat / song.beats) !== Math.floor(visible[j - 1].beat / song.beats)
                    ? 'line '
                    : '')
                }
                style={{ flex: song.author === '本地曲谱' ? 1 : f.duration }}
              >
                {(['right', 'left'] as const).map((h) => (
                  <div key={h} className={'staff ' + (mode !== 'both' && mode !== h ? 'dim' : '')}>
                    <div className="digits">
                      {[...f[h]]
                        .sort((a, b) => b - a)
                        .map((n) => (
                          <span key={n}>
                            {degree(n)}
                            <sup>{n >= 72 ? '·'.repeat(Math.floor(n / 12) - 5) : ''}</sup>
                            <sub>{n < 60 ? '·'.repeat(5 - Math.floor(n / 12)) : ''}</sub>
                          </span>
                        ))}
                    </div>
                    {!f[h].length && <em>–</em>}
                    {h === 'right' && f.duration >= 2 && song.author !== '本地曲谱' && <em>–</em>}
                  </div>
                ))}
              </button>
            ))}
          </div>
          <div className="progress">
            <i style={{ width: (100 * index) / frames.length + '%' }} />
          </div>
        </section>
        <div className="transport">
          <div className="group">
            <button
              className="circle"
              title="重练"
              disabled={recording}
              onClick={() => go(repeat ? start : 0)}
            >
              <RotateCcw />
            </button>
            <div className="modes">
              <button
                className={'follow ' + (!demo && !timed && !rhythm.view.finished ? 'primary' : '')}
                aria-pressed={!demo && !timed && !rhythm.view.finished}
                title="弹对再继续，和弦需按齐"
                onClick={follow}
              >
                <Piano /> 跟弹
              </button>
              <button
                className={'rhythm ' + (timed ? 'primary' : '')}
                aria-pressed={timed}
                onClick={() => (timed ? endRhythm() : beginRhythm())}
                title="一小节预备，按拍连续练习"
              >
                <AudioLines /> {timed ? '结束' : '节奏'}
              </button>
              <button
                className={'preview ' + (demo ? 'primary' : '')}
                disabled={emptyHand}
                title={emptyHand ? '循环范围内没有所选手的音符' : '示范所选声部'}
                onClick={toggle}
              >
                {demo ? <Pause /> : <Play fill="currentColor" />}
                {demo ? '暂停' : '示范'}
              </button>
            </div>
            <select
              className="speed"
              title="示范与节奏练习倍速"
              aria-label="示范倍速"
              value={playback.speed}
              onChange={(e) => playback.setSpeed(+e.target.value)}
            >
              {[0.125, 0.25, 0.5, 0.75, 1, 1.25, 1.5].map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
            <button
              className={'loop ' + (repeat ? 'on' : '')}
              title="循环练习"
              disabled={timed || recording || emptyRange}
              onClick={() => {
                if (!repeat && (index < start || index > end)) go(start)
                setRepeat(!repeat)
              }}
            >
              <Repeat />
              {repeat ? range.join('–') : '循环'}
            </button>
          </div>
          <div className="tempo">
            <button
              className={'click-toggle ' + (clickDemo || timed ? 'on' : '')}
              aria-pressed={clickDemo || timed}
              title="示范节拍器"
              disabled={timed}
              onClick={() => setClickDemo(!clickDemo)}
            >
              <Metronome />
              <span>节拍</span>
            </button>
            <button title="减速" onClick={() => setTempo(Math.max(30, tempo - 4))}>
              <Minus />
            </button>
            <b>
              {tempo} <small>BPM</small>
              {playback.speed !== 1 && (
                <em>
                  {demo || timed ? '实际' : '示范'} {+effectiveBpm.toFixed(2)}
                </em>
              )}
            </b>
            <button title="加速" onClick={() => setTempo(Math.min(220, tempo + 4))}>
              <Plus />
            </button>
          </div>
          <div className="group options">
            <button className={hands ? 'on' : ''} aria-pressed={hands} onClick={() => setHands(!hands)}>
              <HandIcon />
              指法
            </button>
            <button
              title="示范与伴奏声音"
              onClick={() => {
                stopBacking()
                silence()
                setSound(!sound)
              }}
            >
              {sound ? <Volume2 /> : <VolumeX />}
            </button>
          </div>
        </div>
        {demo && (
          <div className="demo-clock">
            <div className="beatlights" aria-label={'第 ' + (playback.light + 1) + ' 拍'}>
              {list(1, playback.count).map((n) => (
                <i key={n} className={n === playback.light + 1 ? 'lit' : ''}>
                  {n}
                </i>
              ))}
            </div>
            <strong>{+effectiveBpm.toFixed(2)} BPM</strong>
            <span>{clickDemo && sound ? '节拍器已开' : '视觉节拍'}</span>
            {recording && <small>只录制你的按键</small>}
          </div>
        )}
        {(timed || rhythm.view.finished) && (
          <BeatStrip
            view={rhythm.view}
            again={() => beginRhythm(true)}
            close={() => {
              rhythm.reset()
              go(index > last ? rhythmOrigin.current : index)
            }}
          />
        )}
        <section className="stage">
          {(demo || timed) && !done && (
            <HoldBars
              notes={timeline[index].filter(
                (s) => s.frame >= (demo ? playback.first : rhythm.first.current),
              )}
              limit={repeat ? range[1] * song.beats : Infinity}
              demo={demo}
              quarter={playback.quarter}
              position={demo ? playback.position : rhythm.position}
              hit={rhythm.hit}
            />
          )}
          <div className="stagebar">
            <div className="cue">
              <i />
              {bad !== null && !demo && !done && target.length ? '错音 ' + name(bad) + ' · 请弹' : guide}
              <strong>
                {done || rhythm.view.finished
                  ? ''
                  : (demo || timed ? target : missing).map(name).join('  ')}
              </strong>
            </div>
            <div className="legend">
              {hands && !done && (
                <small>{skipped ? '复杂指法 · 仅亮键' : hasHint ? '谱内指法' : '建议指法'}</small>
              )}
              {demo ? (
                <>
                  <span className="teacher-tag">示范</span>
                  <span className="player-tag">我弹的</span>
                </>
              ) : (
                <>
                  <span>左手</span>
                  <span>右手</span>
                </>
              )}
              <span className="velocity">
                力度 {velocity || '—'}{' '}
                <i>
                  <b style={{ width: (velocity / 127) * 100 + '%' }} />
                </i>
              </span>
            </div>
          </div>
          <div
            className="instrument"
            data-keys={notes.length >= 76 ? 88 : notes.length >= 55 ? 61 : notes.length}
          >
            <Keyboard
              ref={keyFeedback}
              notes={notes}
              frame={done ? undefined : now}
              mode={mode}
              demo={demo}
              teacher={playback.keys}
              held={gate.held}
              bad={bad}
              fire={fire}
            />
            {hands && <Hands numbers={numbers} poses={poses} count={whites.length} />}
            {demo && held.length > 0 && (
              <div className="player-layer" aria-hidden="true">
                {held
                  .filter((n) => notes.includes(n))
                  .map((n) => (
                    <i
                      key={n}
                      data-note={name(n)}
                      className={black(n) ? 'accidental' : ''}
                      style={{
                        left: (axis(n) / whites.length) * 100 + '%',
                        width: 'clamp(6px,' + 39 / whites.length + '%,16px)',
                      }}
                    />
                  ))}
                {below.length > 0 && <b className="lower">← {below.map(name).join(' ')}</b>}
                {above.length > 0 && <b className="higher">{above.map(name).join(' ')} →</b>}
              </div>
            )}
          </div>
        </section>
        <footer>
          <span>
            {held.length
              ? '已按下  ' + held.map(name).join('  ')
              : online
                ? '电子琴已就绪'
                : '可直接触碰屏幕琴键试弹'}
          </span>
          <button onClick={() => show('settings')}>
            {keyboard ? keyboard + ' 键' : '自动音域'} <ChevronDown />
          </button>
        </footer>
      </main>
      {panel && (
        <div className="shade" onClick={() => setPanel(null)}>
          <aside className={panel === 'coach' ? 'coach-panel' : ''} onClick={(e) => e.stopPropagation()}>
            <div className="modalhead">
              <h2>{titles[panel]}</h2>
              <button title="关闭" onClick={() => setPanel(null)}>
                <X />
              </button>
            </div>
            {panel === 'coach' && (
              <CoachPanel
                report={report}
                log={log}
                paired={!!pairing}
                automatic={autoReview}
                setAutomatic={setAutoReview}
                requestOnOpen={requestOnOpen}
                remove={() => {
                  log.reset()
                  setReport(null)
                }}
                sameSong={
                  song.title === report?.title &&
                  song.frames.length === report?.songLength &&
                  mode === report?.hand
                }
                start={startRecording}
                practice={(bar) => {
                  const j = frames.findIndex(
                    (f) => Math.floor(f.beat / song.beats) + 1 === bar && required(f, mode).length,
                  )
                  if (j < 0) return
                  setSection([bar, bar])
                  setRepeat(true)
                  seek(j)
                  setPanel(null)
                }}
              />
            )}
            {panel === 'library' && (
              <>
                {libraryStatus && <p>{libraryStatus}</p>}
                {local.length > 0 && <h3>Mac 本机曲谱 · {local.length} 首</h3>}
                {[...local, ...songs].map((s, i) => (
                  <div key={i}>
                    {local.length > 0 && i === local.length && <h3>其他曲目</h3>}
                    <button className="item" onClick={() => select(s)}>
                      <Music2 />
                      <span>
                        {s.title}
                        <small>
                          {s.author} · {s.meter} · {s.bpm} BPM
                        </small>
                      </span>
                      {s === song && <Check />}
                    </button>
                  </div>
                ))}
                <input
                  hidden
                  ref={loading}
                  type="file"
                  accept=".mid,.midi,.xml,.musicxml,.mxl"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void load(f)
                    e.target.value = ''
                  }}
                />
                <button className="import" onClick={() => loading.current?.click()}>
                  <Import />
                  导入本地乐谱
                </button>
                <p>
                  Mac 曲谱配对后自动加载。手动导入的 MIDI、MusicXML 和 MXL 仅本次打开有效。采用固定
                  1=C，部分节奏和分手经过简化。
                </p>
                {error && <p className="warn">{error}</p>}
              </>
            )}
            {panel === 'settings' && (
              <>
                <label>
                  显示指号
                  <input
                    type="checkbox"
                    checked={numbers}
                    onChange={(e) => setNumbers(e.target.checked)}
                  />
                </label>
                <label>
                  显示音域
                  <select value={keyboard} onChange={(e) => setKeyboard(+e.target.value)}>
                    <option value="0">自动音域</option>
                    <option value="61">61 键</option>
                    <option value="88">88 键</option>
                  </select>
                </label>
                <label>
                  循环小节
                  <div>
                    {[0, 1].map((i) => (
                      <select
                        key={i}
                        value={range[i]}
                        onChange={(e) => {
                          let a = range[0],
                            b = range[1]
                          if (i === 0) a = +e.target.value
                          else b = +e.target.value
                          setRepeat(false)
                          setSection([Math.min(a, b), Math.max(a, b)])
                        }}
                      >
                        {list(1, Math.min(total, 1000)).map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    ))}
                  </div>
                </label>
                <button
                  className="import"
                  disabled={emptyRange}
                  onClick={() => {
                    setRepeat(true)
                    go(start)
                    setPanel(null)
                  }}
                >
                  {emptyRange ? '该范围内没有音符' : '从第 ' + range[0] + ' 小节开始循环'}
                </button>
                <p>
                  单手示范只显示和播放所选声部。倍速同步调整示范和节奏练习，点节拍器图标可为示范加上拍声。时长条的白线按乐谱移动，彩条随按键填充，满格时松开。秒数是目标时长。
                </p>
                <p>
                  节奏练习先数一小节，再连续走谱。节拍器首拍重音，正确音提前为抢拍、落后为拖拍。音量键同时控制节拍器，计时包含设备和网络延迟。
                </p>
                <p>
                  双手模式等当前音符全部按齐。单手模式自动代弹另一声部。重复音需松开重弹。可在设置中开启建议指号，电子琴不检测真实手指。
                </p>
              </>
            )}
            {panel === 'link' && (
              <>
                <div className="item">
                  {online ? <Wifi /> : <WifiOff />}
                  {connection}
                </div>
                {roundTrip !== null && (
                  <p>
                    与 Mac 通信往返约 {roundTrip} ms，包含网络和两端处理时间，不含琴键扫描和屏幕显示。
                  </p>
                )}
                {pairing ? (
                  <>
                    <p>
                      {pairing.saved
                        ? '已记住这台 Mac。收藏当前网页，下次直接打开或刷新就能连接。'
                        : '浏览器没有保存配对，请保留原始配对链接。'}
                    </p>
                    <p>
                      保持 Mac 唤醒、琴伴运行，两台设备连入同一局域网。切回网页或网络恢复时会自动重连。
                    </p>
                    <button
                      className="item"
                      onClick={() => {
                        if (
                          window.confirm(
                            '忘记本浏览器的配对并刷新？下次需要重新配对，临时导入的曲谱会清除。',
                          )
                        )
                          forgetPairing()
                      }}
                    >
                      忘记此配对
                    </button>
                  </>
                ) : (
                  <>
                    <p>把电子琴用 USB 连接 Mac 并开机。打开琴伴，点「连接 iPad」。</p>
                    <p>
                      首次连接时，用 iPad 扫码，或在 Safari 打开 Mac
                      复制的配对链接。连接成功后收藏网页，以后可以直接打开。
                    </p>
                    <p>Mac 本机点「网页版」即可。请只在可信局域网使用。</p>
                  </>
                )}
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
