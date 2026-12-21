import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { WebSocket } from 'ws'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
const s = spawn('./.test/bridge', { stdio: ['pipe', 'pipe', 'inherit'] })
const timeout = setTimeout(() => {
  s.kill()
  process.exit(1)
}, 30000)
let browser
try {
  const link = (await once(s.stdout, 'data'))[0].toString().trim()
  await delay(350)
  const url = 'ws://127.0.0.1:8788'
  const bad = new WebSocket(url)
  bad.on('message', () => assert.fail('Rejected client received notes'))
  await once(bad, 'open')
  bad.send('invalid')
  await once(bad, 'close')
  const ws = new WebSocket(url),
    events = []
  ws.on('message', (x) => events.push(JSON.parse(x)))
  await once(ws, 'open')
  ws.send(link.split('#')[1])
  await delay(250)
  assert.deepEqual(events[0], [0, 0, 0])
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  const p = await browser.newPage({ viewport: { width: 1024, height: 768 } })
  await p.goto(link)
  await p.getByText('Mac 已连接 · 等待琴').waitFor({ timeout: 5000 })
  const send = (a) => s.stdin.write(a.join(' ') + '\n')
  send([0, 1, 0])
  await p.getByText('GENERAL Piano', { exact: true }).waitFor({ timeout: 2500 })
  await p.getByText('左手', { exact: true }).first().click()
  for (const n of [48, 52]) send([9, n, 74])
  await p.locator('.cue strong').getByText('G3', { exact: true }).waitFor({ timeout: 2500 })
  send([9, 55, 94])
  await p.getByText('自动伴奏中').waitFor({ timeout: 2500 })
  for (const n of [48, 52, 55]) send([8, n, 0])
  await p.getByText('右手', { exact: true }).first().click()
  await delay(200)
  const inputs = process.argv[2]
    ? readFileSync(process.argv[2], 'utf8')
        .split('\n')
        .filter((l) => /^\d+ (90|80) /.test(l))
        .map((l) => {
          const [, t, n, v] = l.split(' ')
          return [parseInt(t, 16) >> 4, parseInt(n, 16), parseInt(v, 16)]
        })
    : [
        [9, 60, 80],
        [8, 60, 0],
        [9, 60, 92],
        [8, 60, 0],
      ]
  const baseline = events.length
  inputs.forEach(send)
  await delay(650)
  assert.deepEqual(
    events.slice(baseline).filter((e) => e[0] >= 8),
    inputs,
  )
  assert.equal(await p.locator('.key.active').count(), 0)
  send([0, 0, 0])
  await p.getByText('Mac 已连接 · 等待琴').waitFor({ timeout: 2500 })
  console.log(
    'PASS: denied invalid pairing, paired two clients, waited for all chord tones, replayed ' +
      inputs.length +
      ' packets, cleared notes on disconnect',
  )
  ws.close()
} finally {
  s.kill()
  await browser?.close()
  clearTimeout(timeout)
}
