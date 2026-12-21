import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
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
import { black, books, degree, Gate, name, required, type Hand, type Song } from './score'
import { subscribe, unlock, play, silence } from './link'
import { Hands, pose, type Pose } from './Hands'
import './style.css'

const list = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const choices = [
  ['left', '左手'],
  ['both', '双手'],
  ['right', '右手'],
] as const
const titles = { library: '我的曲库', settings: '练习设置', link: '连接电子琴' }
function App() {
  const [numbers, setNumbers] = useState(false)
  const [songs, setSongs] = useState(books),
    [song, setSong] = useState(books[0])
  const [mode, setMode] = useState<Hand>('both'),
    [index, setIndex] = useState(0),
    [demo, setDemo] = useState(false)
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
  const [held, setHeld] = useState<number[]>([]),
    [keyboard, setKeyboard] = useState(0)
  const [section, setSection] = useState<[number, number] | null>(null)
  const gate = useRef(new Gate()).current
  const timer = useRef(0),
    current = useRef(0),
    demoRef = useRef(false)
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
  const online = connection === 'GENERAL Piano'
  function release() {
    gate.clear()
    setHeld([])
    setVelocity(0)
  }
  function stop() {
    clearTimeout(contactTimer.current)
    setContact(null)
    clearTimeout(timer.current)
    silence()
    demoRef.current = false
    setDemo(false)
  }
  function seek(n: number) {
    stop()
    gate.seek()
    current.current = n
    setIndex(n)
  }
  const move = useRef<(i: number, auto: boolean) => void>(() => {})
  function advance(i: number, auto: boolean) {
    clearTimeout(timer.current)
    if (i > last || (repeat && i > end)) {
      if (repeat) {
        i = start
      } else {
        demoRef.current = false
        setDemo(false)
        setIndex(last + 1)
        current.current = last + 1
        return
      }
    }
    gate.seek()
    current.current = i
    setIndex(i)
    const f = frames[i]
    if (!auto && required(f, mode).length) return
    if (sound) play(required(f, 'both'), Math.min(2, (f.duration * 60) / tempo))
    timer.current = window.setTimeout(
      () => move.current(i + 1, auto),
      Math.max(45, (((frames[i + 1]?.beat ?? f.beat + f.duration) - f.beat) * 60000) / tempo),
    )
  }
  move.current = advance
  function input(n: number, v: number, touch = false) {
    const i = current.current,
      f = frames[i]
    const need = f && !demoRef.current ? required(f, mode) : []
    if (v) {
      setVelocity(v)
      if (touch && sound) play([n], 0.55)
    }
    const ok = gate.push(n, v > 0, need)
    setHeld([...gate.held].sort((a, b) => a - b))
    if (!ok) return
    clearTimeout(contactTimer.current)
    setContact({ frame: i, notes: need })
    contactTimer.current = window.setTimeout(() => setContact(null), 135)
    if (sound && mode !== 'both')
      play(f[mode === 'left' ? 'right' : 'left'], Math.min(2, (60 / tempo) * f.duration))
    const next = frames[i + 1]
    if (next && !required(next, mode).length && !(repeat && i === end)) {
      current.current = -1
      timer.current = window.setTimeout(
        () => move.current(i + 1, false),
        Math.max(45, ((next.beat - f.beat) * 60000) / tempo),
      )
    } else advance(i + 1, false)
  }
  const incoming = useRef(input)
  const pauseRef = useRef(pauseAtTarget)
  pauseRef.current = pauseAtTarget
  useEffect(() => {
    const cancel = subscribe(
      setConnection,
      (n, v) => incoming.current(n, v),
      () => {
        release()
        pauseRef.current()
      },
    )
    const hide = () => {
      if (document.hidden) {
        pauseRef.current()
        release()
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      cancel()
      stop()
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
  function pauseAtTarget() {
    if (!demoRef.current && current.current === index && (done || target.length)) return
    const next = frames.findIndex((f, i) => i >= index && required(f, mode).length > 0)
    seek(next < 0 ? last + 1 : next)
  }
  function toggle() {
    unlock()
    if (demo) {
      pauseAtTarget()
      return
    }
    demoRef.current = true
    setDemo(true)
    advance(done || index > end || index < start ? start : index, true)
  }
  function go(n: number) {
    const j = Math.max(0, Math.min(last, n))
    if (repeat && (j < start || j > end)) setRepeat(false)
    seek(j)
    if (!required(frames[j], mode).length) advance(j, false)
  }
  function show(p: keyof typeof titles) {
    pauseAtTarget()
    setPanel(p)
    setError('')
  }
  const pageSize = song.author === '本地曲谱' ? 8 : 16
  const page = Math.floor(now.beat / pageSize) * pageSize
  const shown = frames
    .map((f, i) => ({ ...f, i }))
    .filter((f) => f.beat >= page && f.beat < page + pageSize)
  const around = shown.findIndex((f) => f.i === Math.min(index, last))
  const offset = around < 0 ? 0 : Math.floor(around / 16) * 16
  const visible = shown.slice(offset, offset + 16)

  const all = keyboard === 88 ? list(21, 108) : keyboard === 61 ? list(36, 96) : list(41, 79)
  const notes = keyboard === 0 && target.some((n) => n < 41 || n > 79) ? list(21, 108) : all
  const whites = notes.filter((n) => !black(n))
  const axis = (n: number) => whites.filter((k) => k < n).length + (black(n) ? 0 : 0.5)
  const pressed = new Set(demo ? required(now, 'both') : held)
  const contactFrame = contact && !demo ? frames[contact.frame] : null
  const displayed = contactFrame ?? now
  const down = contactFrame && contact ? new Set(contact.notes) : pressed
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
            if (!demo && mode !== 'both' && hand !== mode) return null
            const f = displayed[hand].length
              ? displayed
              : frames.slice(index + 1, index + 5).find((t) => t[hand].length)
            return f && f[hand].every((n) => notes.includes(n)) ? pose(f[hand], side, axis, down) : null
          })
          .filter((p): p is Pose => !!p)
  const missing = target.filter((n) => !gate.fresh.has(n))
  const guide = done
    ? '练习完成'
    : demo
      ? '正在示范'
      : current.current < 0 || !target.length
        ? '自动伴奏中'
        : missing.some((n) => pressed.has(n))
          ? '松开后重弹'
          : '等待弹奏'
  const [bad, setBad] = useState<number | null>(null)
  const badTimer = useRef(0)
  const fire = useRef(input)
  fire.current = (n, v, t) => {
    const f = frames[current.current]
    if (v && f && !demoRef.current && required(f, mode).length && !required(f, mode).includes(n)) {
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
          <div className="seg">
            {choices.map(([key, title]) => (
              <button
                key={key}
                disabled={!frames.some((f) => required(f, key).length)}
                className={mode === key ? 'selected' : ''}
                onClick={() => switchHand(key)}
              >
                {title}
              </button>
            ))}
          </div>
        </div>
        <section className="sheet">
          <div className="sheet-top">
            <strong>
              <span />
              数字简谱
            </strong>
            <div>
              <button
                title="上一小节"
                disabled={bar === 0}
                onClick={() => go(frames.findIndex((f) => f.beat >= (bar - 1) * song.beats))}
              >
                <ChevronLeft />
              </button>
              <span>
                第 <b>{bar + 1}</b> / {total} 小节
              </span>
              <button
                title="下一小节"
                disabled={bar + 1 >= total}
                onClick={() => go(frames.findIndex((f) => f.beat >= (bar + 1) * song.beats))}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
          <div className="score">
            <div className="staves">
              <span>右手</span>
              <span>左手</span>
            </div>
            {visible.map((f, j) => (
              <button
                key={f.i}
                onClick={() => go(f.i)}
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
            <button className="circle" title="重练" onClick={() => go(repeat ? start : 0)}>
              <RotateCcw />
            </button>
            <button className="primary" onClick={toggle}>
              {demo ? <Pause /> : <Play fill="currentColor" />}
              {demo ? '暂停' : '示范'}
            </button>
            <button
              className={'loop ' + (repeat ? 'on' : '')}
              title="循环练习"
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
            <button title="减速" onClick={() => setTempo(Math.max(30, tempo - 4))}>
              <Minus />
            </button>
            <b>
              {tempo} <small>BPM</small>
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
                silence()
                setSound(!sound)
              }}
            >
              {sound ? <Volume2 /> : <VolumeX />}
            </button>
          </div>
        </div>
        <section className="stage">
          <div className="stagebar">
            <div className="cue">
              <i />
              {guide}
              <strong>
                {done ? '' : (demo ? required(now, 'both') : missing).map(name).join('  ')}
              </strong>
            </div>
            <div className="legend">
              <span>左手</span>
              <span>右手</span>
              <span>力度 {velocity || '—'}</span>
            </div>
          </div>
          <div className="instrument" data-keys={notes.length}>
            <div className="keyboard">
              {notes.map((n) => {
                const dark = black(n),
                  active = held.includes(n),
                  focus = demo ? required(now, 'both').includes(n) : target.includes(n)
                return (
                  <button
                    key={n}
                    aria-label={name(n)}
                    className={
                      'key ' +
                      (dark ? 'black ' : '') +
                      (focus ? (now.left.includes(n) ? 'l ' : 'r ') : '') +
                      (active ? 'active ' : '') +
                      (bad === n ? 'bad' : '')
                    }
                    style={{
                      width: ((dark ? 0.6 : 1) / whites.length) * 100 + '%',
                      left: ((axis(n) - (dark ? 0.3 : 0.5)) / whites.length) * 100 + '%',
                    }}
                    onPointerDown={(e) => {
                      e.preventDefault()
                      e.currentTarget.setPointerCapture(e.pointerId)
                      fire.current(n, 88, true)
                    }}
                    onLostPointerCapture={() => fire.current(n, 0, true)}
                  >
                    {!dark && (n % 12 === 0 || focus) && <span>{name(n)}</span>}
                  </button>
                )
              })}
            </div>
            {hands && <Hands numbers={numbers} poses={poses} count={whites.length} />}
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
          <aside onClick={(e) => e.stopPropagation()}>
            <div className="modalhead">
              <h2>{titles[panel]}</h2>
              <button title="关闭" onClick={() => setPanel(null)}>
                <X />
              </button>
            </div>
            {panel === 'library' && (
              <>
                {songs.map((s, i) => (
                  <button key={i} className="item" onClick={() => select(s)}>
                    <Music2 />
                    <span>
                      {s.title}
                      <small>
                        {s.author} · {s.meter} · {s.bpm} BPM
                      </small>
                    </span>
                    {s === song && <Check />}
                  </button>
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
                  MIDI / MusicXML / MXL · 文件只在此页面解析。导入谱按固定 1=C
                  显示音符，简化节奏和左右手分配，刷新后需重新导入。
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
                  onClick={() => {
                    setRepeat(true)
                    go(start)
                    setPanel(null)
                  }}
                >
                  从第 {range[0]} 小节开始循环
                </button>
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
                <p>1. 用 USB 数据线把电子琴接到 Mac 并开机。</p>
                <p>2. 打开 Mac 版琴伴，点击「连接 iPad」。</p>
                <p>3. iPad 连入相同 Wi-Fi，用相机扫码。Mac 重启应用后请重新扫码。只在可信网络上使用。</p>
                <p>
                  Mac 本机可点「网页版」打开。浏览器只接收已配对的琴键消息，无需 MIDI
                  权限。首次使用伴奏请先点一下屏幕开启声音。
                </p>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
