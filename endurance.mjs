import { chromium } from 'playwright-core'
import { inspect } from './inspect.ts'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(new URL('./dist/WebDAQ.html', import.meta.url).href)
  await page.click('#serialTab')
  await page.click('#demo')
  await page.waitForFunction(
    () =>
      +document
        .querySelector('#liveSeq')
        .textContent.split('RX ')[1]
        ?.split(' ')[0] > 1120000,
    null,
    { timeout: 65000 },
  )
  await page.click('#stop')
  await page.waitForFunction(
    () => document.querySelector('#state').textContent === '已停止',
  )
  const pending = page.waitForEvent('download')
  await page.click('#liveSave')
  const bytes = fs.readFileSync(await (await pending).path())
  const r = inspect(bytes)
  assert.equal(bytes.length, 1048576)
  assert.equal(r.frames.length + r.crc, 8192)
  const end = r.frames.at(-1).seq
  const first = r.frames[0].seq
  assert.equal(r.gaps, end - first + 1 - r.frames.length)
  assert.ok(first > 0)
  console.log(
    'PASS browser ring overwrite',
    await page.innerText('#bufferInfo'),
    { first, end, valid: r.frames.length, crc: r.crc, gaps: r.gaps },
  )
} finally {
  await browser.close()
}
