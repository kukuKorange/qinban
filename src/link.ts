import { bindCoach, coachReply } from './coachApi'
const pairingKey = 'qinban.pairing.v1'

function remembered() {
  try {
    return localStorage.getItem(pairingKey) || ''
  } catch {
    return ''
  }
}
function stripCode() {
  if (location.hash) history.replaceState(history.state, '', location.pathname + location.search)
}

export function forgetPairing() {
  try {
    localStorage.removeItem(pairingKey)
  } catch {
    /* storage disabled */
  }
  stripCode()
  location.reload()
}

export function subscribe(
  onState: (s: string) => void,
  event: (n: number, velocity: number) => void,
  clear: () => void,
  onRoundTrip: (ms: number | null) => void,
  onPair: (value: { token: string; saved: boolean } | null) => void,
) {
  let token = location.hash.slice(1) || remembered()
  if (!token) {
    onState('未配对')
    return () => {}
  }
  let ws: WebSocket | undefined,
    retry = 0,
    attempts = 0,
    closed = false,
    last = 0
  let sent: number | null = null
  function ping() {
    if (ws?.readyState !== 1 || sent !== null) return
    sent = performance.now()
    ws.send('ping')
  }
  function disconnect() {
    bindCoach()
    const previous = ws
    ws = undefined
    previous?.close()
    clear()
    sent = null
    onRoundTrip(null)
  }
  function connect() {
    if (closed || ws || !token) return
    clearTimeout(retry)
    const s = new WebSocket('ws://' + location.hostname + ':8788')
    ws = s
    last = Date.now()
    let authenticated = false
    s.onopen = () => {
      if (ws === s) s.send(token)
    }
    s.onmessage = (e) => {
      if (closed || ws !== s) return
      last = Date.now()
      const packet = JSON.parse(e.data)
      if (!Array.isArray(packet)) {
        coachReply(packet)
        return
      }
      const [type, n, v] = packet
      if (type === 1 && sent !== null) {
        onRoundTrip(Math.round(performance.now() - sent))
        sent = null
      }
      if (type === 0) {
        if (!authenticated) {
          // Do not replace a working pairing with an unverified fragment.
          authenticated = true
          bindCoach(s)
          attempts = 0
          let saved = false
          try {
            localStorage.setItem(pairingKey, token)
            saved = remembered() === token
            if (saved) stripCode()
          } catch {
            /* Keep the link usable when browser storage is disabled. */
          }
          onPair({ token, saved })
        }
        ping()
        clear()
        onState(n ? 'GENERAL Piano' : 'Mac 已连接 · 等待琴')
      }
      if (type === 8 || type === 9) event(n, type === 8 ? 0 : v)
      if (type === 11 && (n === 120 || n === 123)) clear()
    }
    s.onclose = (e) => {
      if (closed || ws !== s) return
      disconnect()
      if (e.code === 1008) {
        const saved = remembered()
        if (saved && saved !== token) {
          token = saved
          connect()
          return
        }
        if (saved === token) {
          try {
            localStorage.removeItem(pairingKey)
          } catch {
            /* unavailable */
          }
        }
        token = ''
        stripCode()
        onPair(null)
        onState('配对已失效')
        return
      }
      onState('正在重连 Mac')
      retry = window.setTimeout(connect, Math.min(5000, 400 * 2 ** Math.min(attempts++, 4)))
    }
  }
  function resume() {
    if (closed || !token || document.hidden) return
    // iPad can suspend timers and leave a dead socket reporting OPEN.
    if (ws && Date.now() - last > 12000) disconnect()
    if (!ws) connect()
    else ping()
  }
  function storage(e: StorageEvent) {
    if (e.key === pairingKey && e.oldValue === token && e.newValue !== token) location.reload()
  }
  connect()
  const timer = window.setInterval(() => {
    if (!ws) return
    if (Date.now() - last > 15000) {
      disconnect()
      onState('正在重连 Mac')
      connect()
    } else ping()
  }, 5000)
  window.addEventListener('online', resume)
  window.addEventListener('pageshow', resume)
  window.addEventListener('storage', storage)
  document.addEventListener('visibilitychange', resume)
  return () => {
    closed = true
    bindCoach()
    clearTimeout(retry)
    clearInterval(timer)
    window.removeEventListener('online', resume)
    window.removeEventListener('pageshow', resume)
    window.removeEventListener('storage', storage)
    document.removeEventListener('visibilitychange', resume)
    ws?.close()
  }
}
let ctx: AudioContext | undefined
export function unlock() {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') return ctx.resume().catch(() => {})
}
const voices = new Set<OscillatorNode>()
export function silence() {
  for (const v of voices) v.stop()
  voices.clear()
}
export function play(notes: number[], duration: number) {
  if (!ctx || ctx.state !== 'running') return
  const now = ctx.currentTime
  for (const n of notes) {
    for (const h of [1, 2, 3]) {
      const osc = ctx.createOscillator(),
        gain = ctx.createGain()
      osc.frequency.value = 440 * 2 ** ((n - 69) / 12) * h
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(
        0.16 / (h * h * Math.max(1, Math.sqrt(notes.length))),
        now + 0.009,
      )
      gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.15, duration) + 0.25)
      osc.connect(gain).connect(ctx.destination)
      osc.start(now)
      osc.stop(now + duration + 0.35)
      voices.add(osc)
      osc.onended = () => voices.delete(osc)
    }
  }
}

// Schedule clicks against the audio clock instead of accumulating JS timer drift.
export function clockMs() {
  return ctx?.state === 'running' ? ctx.currentTime * 1000 : performance.now()
}
export function tick(accent: boolean, delayMs: number) {
  if (!ctx || ctx.state !== 'running') return
  const start = ctx.currentTime + Math.max(0, delayMs) / 1000
  const osc = ctx.createOscillator(),
    gain = ctx.createGain()
  osc.frequency.value = accent ? 1480 : 960
  gain.gain.setValueAtTime(0.001, start)
  gain.gain.linearRampToValueAtTime(accent ? 0.23 : 0.15, start + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.067)
  osc.connect(gain).connect(ctx.destination)
  osc.start(start)
  osc.stop(start + 0.072)
  voices.add(osc)
  osc.onended = () => voices.delete(osc)
}

// A demo note is released by the score clock, so changing speed mid-note
// never retriggers its attack or cuts off a sustained voice.
export function soundNote(note: number, count: number) {
  const audio = ctx
  if (!audio) return () => {}
  const start = audio.currentTime
  const nodes = [1, 2, 3].map((h) => {
    const osc = audio.createOscillator(),
      gain = audio.createGain()
    const peak = 0.16 / (h * h * Math.sqrt(Math.max(1, count)))
    osc.frequency.value = 440 * 2 ** ((note - 69) / 12) * h
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(peak, start + 0.009)
    gain.gain.setTargetAtTime(peak * 0.18, start + 0.009, 0.28)
    osc.connect(gain).connect(audio.destination)
    osc.start()
    voices.add(osc)
    osc.onended = () => voices.delete(osc)
    return { osc, gain }
  })
  return () => {
    const now = audio.currentTime
    for (const { osc, gain } of nodes) {
      if (!voices.has(osc)) continue
      gain.gain.setTargetAtTime(0, Math.max(now, start + 0.01), 0.022)
      osc.stop(now + 0.14)
    }
  }
}
