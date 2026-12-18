import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(new URL('./dist/WebDAQ.html', import.meta.url).href)
  await page.waitForSelector('#gain', { timeout: 4000 })
  const text = (id) => page.locator('#' + id).innerText()
  assert.match(await text('metrics'), /985/)
  if (process.env.SHOT)
    await page.screenshot({ path: process.env.SHOT, fullPage: true })
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 })
    for (let i = 0; i < 2; i++) {
      await page.click('#lang')
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'overflow ' + width,
      )
    }
  }
  await page.click('#reset')
  assert.match(await text('metrics'), /1000 \/ 1000/)
  await page.locator('#loss').press('ArrowRight')
  assert.match(await text('metrics'), /999/)
  await page.locator('#presets button').nth(2).click()
  const before = await text('power')
  await page.locator('#filter').press('Space')
  assert.notEqual(before, await text('power'))
  await page.selectOption('#bank', '28')
  await page.selectOption('#channel', '31')
  await page.click('#play')
  await page.waitForFunction(() => +document.querySelector('#seek').value > 0)
  await page.locator('#seek').press('Home')
  assert.match(await text('play'), /播放/)
  for (const type of ['csv', 'bin']) {
    const download = page.waitForEvent('download')
    await page.click('#' + type)
    const bytes = fs.readFileSync(await (await download).path())
    if (type === 'csv') assert.equal(bytes.toString().split('\n').length, 1001)
    else assert.equal(bytes.length, 128000)
  }
  assert.match(await text('pairCh'), /CH32/)
  await page.locator('#presets button').nth(3).click()
  const pending = page.waitForEvent('download')
  await page.click('#bin')
  const file = fs.readFileSync(await (await pending).path())
  await page.click('#analyze')
  await page.click('#example')
  assert.match(await text('stats'), /985/)
  const upload = (buffer) =>
    page.setInputFiles('#file', {
      name: 'test.bin',
      mimeType: 'application/octet-stream',
      buffer,
    })
  await upload(Buffer.alloc(130))
  await page.getByText(/没有找到/).waitFor({ timeout: 3000 })
  assert.ok(await page.isHidden('#report'))
  await upload(file)
  await page.waitForSelector('#report', { timeout: 3000 })
  assert.match(await text('stats'), /985/)
  await page.selectOption('#rawCh', '31')
  await page.locator('#events button').last().click()
  assert.ok(+(await page.inputValue('#position')) > 0)
  await page.selectOption('#kind', 'crc')
  assert.equal(await page.locator('#events button').count(), 5)
  await page.locator('#events button').first().click()
  assert.match(await text('range'), /◆ SEQ/)
  const events = page.waitForEvent('download')
  await page.click('#eventsCsv')
  assert.match(fs.readFileSync(await (await events).path(), 'utf8'), /,crc,1/)
  if (process.env.SHOT)
    await page.screenshot({
      path: process.env.SHOT + '.diag.png',
      fullPage: true,
    })
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 })
    for (let i = 0; i < 2; i++) {
      await page.click('#lang')
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'import overflow ' + width,
      )
    }
  }
  await page.click('#virtual')
  assert.match(await text('metrics'), /985/)
  assert.deepEqual(errors, [])
  console.log(
    'PASS offline Chrome, bilingual layout, keyboard, controls and downloads',
  )
} finally {
  await browser.close()
}
