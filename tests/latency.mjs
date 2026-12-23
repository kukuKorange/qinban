// Measure DOM feedback and frame scheduling separately under a steady stream of input.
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
  // Exercise the actual wood background. An absent texture would give a
  // misleadingly good result if the Mac asset handler stopped serving it.
  await p.evaluate(async () => {
    const background = getComputedStyle(document.body).backgroundImage
    const url = background.match(/url\("([^"]+\.webp)"\)/)?.[1]
    if (!url) throw new Error('Expected the static classroom texture')
    const texture = new Image()
    texture.src = url
    await texture.decode()
  })
  await p.waitForTimeout(600)
  for (const demo of [false, true]) {
    if (demo) {
      await p.getByTitle('重练').tap()
      await p.locator('.preview').tap()
      await p.locator('.holds').waitFor()
    }
    const results = await p.evaluate(async (demo) => {
      const times = [],
        frames = [],
        nextFrames = [],
        pending = []
      let deadline = performance.now() + 30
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
          // Keep sending even if the renderer misses a frame. Waiting for
          // each paint before the next message hides bursts of queued keys.
          await new Promise((resolve) => setTimeout(resolve, Math.max(0, deadline - performance.now())))
          const start = performance.now()
          deadline = Math.max(start, deadline) + 52
          window.synth(note, v)
          if (key.classList.contains(field) !== !!v) {
            throw new Error('Missing immediate update ' + note + ' velocity ' + v)
          }
          times.push(performance.now() - start)
          pending.push(
            new Promise((resolve) => {
              requestAnimationFrame(() => {
                frames.push(performance.now() - start)
                requestAnimationFrame(() => {
                  nextFrames.push(performance.now() - start)
                  resolve()
                })
              })
            }),
          )
        }
      }
      await Promise.race([
        Promise.all(pending),
        new Promise((_, reject) => setTimeout(() => reject(new Error('No frame after input')), 2500)),
      ])
      return { times, frames, nextFrames }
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
      'second rAF',
      stats(results.nextFrames),
    )
    // Catch major rendering stalls while tolerating slower headless hosts.
    assert.ok(stats(results.frames)[0] < 50, 'Median wait for a frame reached 50 ms')
    assert.ok(stats(results.nextFrames)[1] < 120, 'P95 wait for two frames reached 120 ms')
  }
} finally {
  await browser.close()
}
