import type { Report } from './coach'

type Reply = { id: number; configured?: boolean; text?: string; error?: string }
let socket: WebSocket | undefined,
  nextId = 0
const pending = new Map<number, (result: Reply) => void>()
export function bindCoach(s?: WebSocket) {
  socket = s
  if (!s)
    for (const [id, finish] of pending) finish({ id, error: '与 Mac 的连接已断开，请重连后再试。' })
}
export function coachReply(reply: Reply) {
  pending.get(reply.id)?.(reply)
}
export function requestCoach(summary?: Report['summary']): Promise<Reply> {
  return new Promise((resolve) => {
    const id = ++nextId
    if (socket?.readyState !== 1) {
      resolve({ id, error: '请先连接 Mac 版琴伴。' })
      return
    }
    const timer = window.setTimeout(
      () => finish({ id, error: '等待超时，请检查 Mac 版本及网络连接。' }),
      summary ? 42000 : 6000,
    )
    function finish(result: Reply) {
      clearTimeout(timer)
      pending.delete(id)
      resolve(result)
    }
    pending.set(id, finish)
    try {
      socket.send(JSON.stringify({ id, summary }))
    } catch {
      finish({ id, error: '未能发送请求，请检查与 Mac 的连接。' })
    }
  })
}
