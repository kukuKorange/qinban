export function subscribe(
  onState: (s: string) => void,
  event: (n: number, velocity: number) => void,
  clear: () => void,
) {
  const token = location.hash.slice(1)
  if (!token) {
    onState('未配对')
    return () => {}
  }
  let ws: WebSocket | undefined,
    retry = 0,
    closed = false,
    last = 0
  function connect() {
    if (closed) return
    const s = new WebSocket('ws://' + location.hostname + ':8788')
    ws = s
    last = Date.now()
    s.onopen = () => s.send(token)
    s.onmessage = (e) => {
      last = Date.now()
      const [type, n, v] = JSON.parse(e.data)
      if (type === 0) {
        clear()
        onState(n ? 'GENERAL Piano' : 'Mac 已连接 · 等待琴')
      }
      if (type === 8 || type === 9) event(n, type === 8 ? 0 : v)
      if (type === 11 && (n === 120 || n === 123)) clear()
    }
    s.onclose = () => {
      if (closed || ws !== s) return
      clear()
      onState('已断开 · 请检查配对')
      retry = window.setTimeout(connect, 2200)
    }
  }
  connect()
  const timer = setInterval(() => {
    if (Date.now() - last > 15000) ws?.close()
    else if (ws?.readyState === 1) ws.send('ping')
  }, 5000)
  return () => {
    closed = true
    clearTimeout(retry)
    clearInterval(timer)
    ws?.close()
  }
}
let ctx: AudioContext | undefined
export function unlock() {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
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
