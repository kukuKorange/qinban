import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, webkit } from 'playwright-core'
import { WebSocket } from 'ws'
import assert from 'node:assert/strict'

const directory = mkdtempSync(join(tmpdir(), 'qinban-test-'))
const file = join(directory, 'pairing')
let server, browser
async function start() {
  server = spawn('./.test/bridge', [], {
    env: { ...process.env, TEST_PAIRING_FILE: file },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const link = (await once(server.stdout, 'data'))[0].toString().trim()
  await delay(350)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  return link
}
async function stop() {
  const done = once(server, 'exit')
  server.kill()
  await done
  server = undefined
}
const timeout = setTimeout(() => {
  server?.kill()
  process.exit(1)
}, 80000)
try {
  const link = await start()
  const base = new URL(link).origin + '/'
  const code = link.split('#')[1]
  const auth = { headers: { Authorization: 'Bearer ' + code } }
  const songs = await (await fetch(base + 'practice', auth)).json()
  browser = process.env.SAFARI
    ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
    : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true })
  let p = await context.newPage()
  const state = async (text) =>
    p.locator('.connection').filter({ hasText: text }).waitFor({ timeout: 6000 })
  const connected = () => state('Mac 已连接')
  const tokenSaved = () => p.evaluate(() => !!localStorage.getItem('qinban.pairing.v1'))
  const send = (line) => server.stdin.write(line + '\n')
  const verifyLibrary = async () => {
    if (!songs.length) return
    await p.getByRole('button', { name: '曲库' }).tap()
    await p.locator('aside h3').first().waitFor({ timeout: 5000 })
    assert.equal(await p.locator('aside .item').count(), songs.length + 3)
    await p.getByTitle('关闭').tap()
  }
  await p.goto(link)
  await connected()
  assert.ok(await tokenSaved())
  assert.ok(p.url() === base)
  await p.reload()
  await connected()
  await verifyLibrary()
  await p.close()
  p = await context.newPage()
  await p.goto(base)
  await connected()
  await verifyLibrary()
  console.log('PASS: refresh, bookmark, new tab, authenticated library')
  send('0 1 0')
  await state('GENERAL Piano')
  send('9 60 77')
  await p.locator('.key.active').waitFor({ timeout: 2500 })
  await stop()
  await state('正在重连')
  assert.equal(await p.locator('.key.active').count(), 0)
  assert.ok(await tokenSaved())
  const restarted = await start()
  assert.ok(restarted === link, 'pairing changed on restart')
  await connected()
  send('0 1 0')
  await state('GENERAL Piano')
  send('9 62 77')
  await p.locator('.key.active[aria-label="D4"]').waitFor({ timeout: 2500 })
  send('8 62 0')
  await p.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 30000
    window.dispatchEvent(new Event('pageshow'))
    Date.now = now
    window.dispatchEvent(new Event('online'))
  })
  await p.waitForTimeout(600)
  await state('GENERAL Piano')
  send('9 64 77')
  await p.locator('.key.active[aria-label="E4"]').waitFor({ timeout: 2500 })
  send('8 64 0')
  console.log('PASS: reconnect after Mac restart and stale iPad socket, MIDI input restored')
  send('reset')
  const fresh = (await once(server.stdout, 'data'))[0].toString().trim()
  assert.ok(fresh !== link)
  await state('配对已失效')
  assert.ok(!(await tokenSaved()))
  assert.equal((await fetch(base + 'practice', auth)).status, 404)
  const stale = new WebSocket('ws://127.0.0.1:8788')
  await once(stale, 'open')
  stale.send(code)
  assert.equal((await once(stale, 'close'))[0], 1008)
  await p.goto(fresh)
  await state('GENERAL Piano')
  await p.locator('.connection').tap()
  p.once('dialog', (dialog) => dialog.accept())
  await p.getByRole('button', { name: '忘记此配对' }).tap()
  await state('未配对')
  assert.ok(!(await tokenSaved()))
  await p.reload()
  await state('未配对')
  await stop()
  assert.ok((await start()) === fresh, 'reset did not persist')
  console.log('PASS: reset revokes live and old links, browser forget, pairing rotation persists')
} finally {
  clearTimeout(timeout)
  if (server) await stop()
  await browser?.close()
  rmSync(directory, { recursive: true, force: true })
}
