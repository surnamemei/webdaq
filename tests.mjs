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
