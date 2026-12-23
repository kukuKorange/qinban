// Developer-only asset build. Keep the procedural source out of the live
// practice room: WebKit can run its turbulence filters on every key repaint.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const source = await readFile(new URL('../src/grain.svg', import.meta.url))
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  const webp = await page.evaluate(async (svg) => {
    const image = new Image()
    image.src = 'data:image/svg+xml;base64,' + svg
    await image.decode()
    const tile = document.createElement('canvas')
    tile.width = image.naturalWidth
    tile.height = image.naturalHeight
    const ctx = tile.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const url = tile.toDataURL('image/webp', 0.82)
    if (!url.startsWith('data:image/webp;')) throw new Error('WebP encoder unavailable')
    return url.split(',')[1]
  }, source.toString('base64'))
  await writeFile(new URL('../src/grain.webp', import.meta.url), Buffer.from(webp, 'base64'))
} finally {
  await browser.close()
}
