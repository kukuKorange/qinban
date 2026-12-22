// Local measurement from browser message dispatch to a key DOM update.
// Excludes Wi-Fi, Core MIDI and physical screen scan-out.
import { chromium, webkit } from 'playwright-core'
import assert from 'node:assert/strict'
const safari = !!process.env.SAFARI
const browser = safari
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await browser.newPage({
    viewport: { width: 1024, height: 768 },
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  await p.addInitScript(() => {
    window.WebSocket = class {
      constructor() {
        window.synth = (n, v) => this.onmessage({ data: JSON.stringify([v ? 9 : 8, n, v]) })
      }
      send() {}
      close() {}
    }
  })
  await p.route('**/practice', (route) => route.fulfill({ json: [] }))
  await p.goto((process.env.TEST_URL || 'http://127.0.0.1:8787/') + '#benchmark')
  await p.waitForFunction(() => window.synth && document.querySelector('.key'))
  await p.getByRole('button', { name: '右手', exact: true }).tap()
  await p.waitForTimeout(600)
  for (const demo of [false, true]) {
    if (demo) {
      await p.getByTitle('重练').tap()
      await p.locator('.preview').tap()
      await p.locator('.holds').waitFor()
    }
    const results = await p.evaluate(async (demo) => {
      const times = [],
        frames = []
      const field = demo ? 'played' : 'active'
      for (let i = 0; i < 30; i++) {
        const note = demo
          ? 64
          : [
              60, 60, 67, 67, 69, 69, 67, 65, 65, 64, 64, 62, 62, 60, 67, 67, 65, 65, 64, 64, 62, 67, 67,
              65, 65, 64, 64, 62, 60, 60,
            ][i]
        const key = document.querySelectorAll('.key')[note - 41]
        for (const v of [85, 0]) {
          const start = performance.now()
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(
              () => reject(new Error('Missing update ' + note + ' velocity ' + v)),
              2500,
            )
            const observer = new MutationObserver(() => {
              if (key.classList.contains(field) !== !!v) return
              clearTimeout(timeout)
              observer.disconnect()
              times.push(performance.now() - start)
              requestAnimationFrame(() => {
                frames.push(performance.now() - start)
                resolve()
              })
            })
            observer.observe(key, { attributes: true })
            window.synth(note, v)
          })
          await new Promise((done) => setTimeout(done, 32))
        }
      }
      return { times, frames }
    }, demo)
    const stats = (nums) => {
      assert.equal(nums.length, 60)
      nums.sort((a, b) => a - b)
      return [nums[29], nums[56], nums[59]].map((v) => +v.toFixed(2))
    }
    console.log(
      safari ? 'WebKit' : 'Chrome',
      demo ? 'demo' : 'follow',
      'ms [median,p95,max]',
      'DOM',
      stats(results.times),
      'next rAF',
      stats(results.frames),
    )
  }
} finally {
  await browser.close()
}
