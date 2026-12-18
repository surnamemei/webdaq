import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  encode,
  decode,
  checksum,
  Stream,
  delta,
  capture,
  notch,
  psd,
  csv,
} from './core.ts'
const ref = Buffer.from(fs.readFileSync('reference.hex', 'utf8').trim(), 'hex')
const xs = Array(8).fill([-8388608, 8388607, -1, 0]).flat()
assert.equal(checksum(Buffer.from('123456789')), 0x29b1)
assert.deepEqual(
  Buffer.from(
    encode(4294967295, 12345, xs, 3, 16, [-3, -2, -1, 0, 1, 2], 4120),
  ),
  ref,
)
assert.deepEqual(decode(ref).counts, xs)
assert.equal(delta(0, decode(ref).seq), 1)
const bad = Buffer.from(ref)
bad[52] ^= 4
assert.equal(decode(bad), null)
for (const size of [1, 7, 127, 128, 371]) {
  const bytes = Buffer.concat([Buffer.from([170, 85]), ref, bad, ref])
  const s = new Stream(),
    out = []
  for (let i = 0; i < bytes.length; i += size)
    out.push(...s.push(bytes.subarray(i, i + size)))
  assert.equal(out.length, 2)
  assert.equal(s.rejected, 1)
}
const p = { loss: 1, crc: 0.5, gain: 5000, ppm: 500, line: 16 }
const r = capture(p)
assert.deepEqual([r.valid, r.lost, r.crc, r.wire.length], [985, 10, 5, 126720])
assert.ok(r.rows.some((a) => a.clip.includes(true)))
assert.deepEqual(capture(p).wire, r.wire)
const lines = csv(r, p).split('\r\n')
assert.equal(lines.length, 1001)
assert.ok(lines.every((l) => l.split(',').length === 42))
assert.ok(lines.find((l) => l.includes(',lost,')).endsWith(','.repeat(32)))
const good = capture({ ...p, loss: 0, crc: 0, gain: 1, line: 35 })
assert.equal(good.drift, 1998)
const v = good.rows.map((a) => a.values[0])
assert.ok(psd(v)[200] - psd(notch(v))[200] > 40)
assert.ok(
  Math.abs(
    psd(v).reduce((sum, x) => sum + 10 ** (x / 10), 0) * 0.25 -
      (28 ** 2 + 6 ** 2 + 35 ** 2) / 2,
  ) < 1,
)
assert.deepEqual(notch([2, NaN, 1]).slice(2), notch([1]))
console.log(
  'PASS protocol, stream recovery, fault accounting, CSV, clock, notch and spectral power',
)
import { inspect, eventCsv, errors, maxBytes } from './inspect.ts'
const snapshot = inspect(r.wire)
assert.equal(snapshot.frames.length, 985)
assert.equal(snapshot.crc, 5)
assert.equal(snapshot.gaps, 15)
assert.equal(snapshot.unverified, 640)
const frame = (seq, time) => encode(seq, time, Array(32).fill(0))
const noisy = inspect(
  Buffer.concat([
    Buffer.from([1, 2]),
    frame(0xffffffff, 0xfffffffe),
    frame(0, 2),
    bad,
    frame(2, 4002),
    frame(2, 4002),
    frame(1, 4000),
    frame(999999, 5000),
    ref.subarray(0, 37),
  ]),
)
assert.deepEqual(
  [
    noisy.frames.length,
    noisy.crc,
    noisy.gaps,
    noisy.duplicates,
    noisy.jumps,
    noisy.clock,
    noisy.tail,
    noisy.unverified,
  ],
  [6, 1, 1, 1, 2, 2, 37, 167],
)
assert.ok(eventCsv(noisy).includes('258,crc,1'))
assert.equal(inspect(bad).frames.length, 0)
assert.equal(inspect(ref).rails, 16)
assert.throws(() => inspect(new Uint8Array(maxBytes + 1)), RangeError)
assert.equal(errors([3, NaN, 4], [0, 100, 0]), Math.sqrt(12.5))
console.log(
  'PASS import, gap classification, wraps, truncation, events, paired RMSE',
)
import { Ring, Monitor, Receiver } from './live.ts'
for (const size of [1, 7, 128, 1000]) {
  const ring = new Ring(size)
  let input = Buffer.alloc(0)
  for (const n of [0, 1, 5, 3, 300, 92, 511, 2048, 7]) {
    const chunk = Buffer.from(
      Array.from({ length: n }, (_, i) => (i * 3 + input.length) % 251),
    )
    input = Buffer.concat([input, chunk])
    ring.write(chunk)
    assert.deepEqual(Buffer.from(ring.snapshot()), input.subarray(-size))
    assert.equal(ring.total, input.length)
  }
}
const monitor = new Monitor(0)
for (let i = 0; i < r.wire.length; i += 73)
  monitor.push(r.wire.subarray(i, i + 73))
monitor.tick(1200)
assert.equal(monitor.bytesPerSecond, 105600)
assert.equal(monitor.fps, 985 / 1.2)
assert.equal(monitor.samples.length, 250)
assert.equal(monitor.gaps, 15)
assert.equal(monitor.parser.rejected, 5)
monitor.tick(2300)
assert.equal(monitor.fps, 0)
assert.deepEqual(monitor.ring.snapshot(), r.wire)
const rec = new Receiver()
let closes = 0,
  controller
const serial = {
  readable: null,
  async open(options) {
    assert.equal(options.baudRate, 460800)
    this.readable = new ReadableStream({
      start(c) {
        controller = c
      },
    })
  },
  async close() {
    assert.equal(this.readable.locked, false)
    closes++
  },
}
const wait = () => new Promise((resolve) => setTimeout(resolve, 0))
const first = rec.start(async () => serial, 460800)
await wait()
controller.enqueue(ref.subarray(0, 20))
await wait()
controller.error(new Error('unplugged'))
await first
assert.equal(rec.state, 'lost')
assert.equal(rec.monitor.ring.total, 20)
await rec.start(async () => {
  throw new DOMException('cancel', 'NotFoundError')
}, 460800)
assert.equal(rec.state, 'cancelled')
assert.equal(rec.port, serial)
const second = rec.start(async () => rec.port, 460800)
await wait()
assert.equal(rec.monitor.ring.total, 20)
controller.enqueue(ref)
await wait()
assert.equal(rec.monitor.valid, 1)
assert.equal(rec.monitor.ring.total, 128)
await rec.stop()
await second
assert.equal(rec.state, 'stopped')
assert.equal(closes, 2)
console.log(
  'PASS ring wrap, fragmented input, rate, disconnect, cancel, reconnect and stop',
)
