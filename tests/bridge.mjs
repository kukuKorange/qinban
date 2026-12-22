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
}, 85000)
let browser
try {
  const link = (await once(s.stdout, 'data'))[0].toString().trim()
  await delay(350)
  const base = new URL(link).origin
  assert.equal((await fetch(base + '/practice')).status, 404)
  assert.equal((await fetch(base + '/practice/0')).status, 404)
  const catalog = await (
    await fetch(base + '/practice', { headers: { Authorization: 'Bearer ' + link.split('#')[1] } })
  ).json()
  assert.ok(Array.isArray(catalog))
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
  // Simulate a busy SwiftUI thread while the input queue delivers a chord.
  s.stdin.write('busy\n')
  assert.equal((await once(s.stdout, 'data'))[0].toString().trim(), 'busy')
  const startBusy = performance.now()
  const received = once(ws, 'message')
  s.stdin.write('9 60 72\n8 60 0\n')
  await received
  const elapsed = performance.now() - startBusy
  assert.ok(elapsed < 350, 'MIDI relay waited on the blocked main thread')
  console.log('PASS: note arrived in ' + elapsed.toFixed(1) + ' ms during a 500 ms UI stall')
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  const p = await browser.newPage({ viewport: { width: 1024, height: 768 } })
  await p.goto(link)
  await p.getByText('Mac 已连接 · 等待琴').waitFor({ timeout: 5000 })
  const send = (a) => s.stdin.write(a.join(' ') + '\n')
  send([0, 1, 0])
  await p.getByText('GENERAL Piano', { exact: true }).waitFor({ timeout: 2500 })
  await p.locator('.connection').click()
  await p.getByText(/与 Mac 通信往返约 [0-9]+ ms/).waitFor({ timeout: 3000 })
  await p.getByTitle('关闭').click()
  await p.getByText('左手', { exact: true }).first().click()
  for (const n of [48, 52]) send([9, n, 74])
  await p.locator('.cue strong').getByText('G3', { exact: true }).waitFor({ timeout: 2500 })
  send([9, 55, 94])
  const cursor = () =>
    p.locator('.beat').evaluateAll((es) => es.findIndex((e) => e.classList.contains('now')))
  const waitAt = async (index) =>
    p.waitForFunction(
      (i) => [...document.querySelectorAll('.beat')].findIndex((e) => e.classList.contains('now')) === i,
      index,
      { timeout: 2500 },
    )
  await waitAt(4)
  for (const n of [48, 52, 55]) send([8, n, 0])
  // A second chord can arrive immediately during the previous bar's backing.
  for (const n of [48, 53, 57]) send([9, n, 77])
  await waitAt(7)
  for (const n of [48, 53, 57]) send([8, n, 0])
  send([9, 63, 70])
  send([8, 63, 0])
  await delay(3200)
  assert.equal(await cursor(), 7)
  console.log(
    'PASS: consecutive chords accepted immediately; wrong notes and backing timer cannot advance the cursor',
  )

  await p.getByText('右手', { exact: true }).first().click()
  await delay(200)
  await p.getByRole('button', { name: '节奏', exact: true }).click()
  await p.waitForFunction(() => document.querySelector('.hold')?.dataset.state === '按下', undefined, {
    timeout: 5500,
  })
  send([9, 60, 88])
  await p.waitForFunction(() => document.querySelector('.hold')?.dataset.state === '按住', undefined, {
    timeout: 1100,
  })
  await delay(200)
  send([8, 60, 0])
  await p.waitForFunction(() => document.querySelector('.hold')?.dataset.state === '早松', undefined, {
    timeout: 1000,
  })
  const percent = () => p.locator('.rail').first().getAttribute('aria-valuenow')
  const frozen = await percent()
  assert.ok(+frozen > 10 && +frozen < 80)
  await delay(65)
  assert.equal(await percent(), frozen)
  await p.getByRole('button', { name: '跟弹', exact: true }).click()
  await p.getByTitle('重练').click()
  console.log('PASS: MIDI note-on fills the hold bar, note-off freezes early release')
  const speed = p.getByLabel('示范倍速')
  await speed.selectOption('0.125')
  await p.locator('.preview').click()
  const demoKey = p.locator('.key.active[aria-label="C4"]')
  await demoKey.waitFor({ timeout: 2000 })
  const fingers = await p.locator('.hands').getAttribute('data-pose')
  for (const n of [60, 63, 67]) send([9, n, 86])
  await p.waitForFunction(() => document.querySelectorAll('.player-layer i').length === 3)
  assert.equal(await p.locator('.played.active').count(), 1)
  assert.equal(await p.locator('.played.black').count(), 1)
  assert.equal(await p.locator('.key.active').count(), 1)
  assert.equal(await p.locator('.hands').getAttribute('data-pose'), fingers)
  const offsets = await p.locator('.player-layer i').evaluateAll((dots) =>
    dots.map((dot) => {
      const a = dot.getBoundingClientRect()
      const b = document
        .querySelector('button[aria-label="' + dot.dataset.note + '"]')
        .getBoundingClientRect()
      return Math.abs(a.x + a.width / 2 - b.x - b.width / 2)
    }),
  )
  assert.ok(offsets.every((x) => x < 1))
  await p.screenshot({ path: '.test/live-demo.png' })
  send([8, 60, 0])
  await p.waitForFunction(() => document.querySelectorAll('.played').length === 2)
  assert.equal(await demoKey.count(), 1)
  for (const n of [30, 90]) send([9, n, 64])
  await p.locator('.player-layer .lower').waitFor({ timeout: 1000 })
  await p.locator('.player-layer .higher').waitFor({ timeout: 1000 })
  for (const n of [30, 63, 67, 90]) send([8, n, 0])
  await p.locator('.player-layer').waitFor({ state: 'detached', timeout: 1200 })
  assert.equal(await cursor(), 0)
  await p.locator('.preview').click()
  await speed.selectOption('1')
  console.log(
    'PASS: MIDI overlays align with black/white demo keys, preserve teacher poses, and clear independently',
  )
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
  if (catalog.length) {
    const tap = async (text) =>
      p.getByRole('button', { name: text, exact: true }).click({ timeout: 3000 })
    const step = () =>
      p.locator('.beat').evaluateAll((es) => es.findIndex((e) => e.classList.contains('now')))
    for (let i = 0; i < catalog.length; i++) {
      await tap('曲库')
      await p.locator('aside h3').first().waitFor({ timeout: 3500 })
      await p.locator('aside .item').nth(i).click()
      assert.equal(
        await p.locator('.song').textContent(),
        catalog[i].name.replace(/^\d+\s*-\s*/, '').replace(/\.[^.]+$/, ''),
      )
      assert.equal(await p.locator('.follow').getAttribute('aria-pressed'), 'true')
      const keys = await p
        .locator('.key.r,.key.l')
        .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
      assert.ok(keys.length)
      const start = await step()
      send([9, 1, 42])
      send([8, 1, 0])
      await delay(500)
      assert.equal(await step(), start)
      for (const key of keys) {
        const n =
          12 * (Number(key.at(-1)) + 1) +
          ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'].indexOf(key.slice(0, -1))
        send([9, n, 76])
      }
      await delay(260)
      assert.notEqual(await step(), start)
      send([11, 123, 0])
      console.log(
        'Practice file',
        i + 1,
        'loaded, wrong input held, correct input advanced.',
        await p.locator('.sheet-top b').locator('..').textContent(),
      )
    }
  }
  ws.close()
} finally {
  s.kill()
  await browser?.close()
  clearTimeout(timeout)
}
