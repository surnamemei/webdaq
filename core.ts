export const N = 1000,
  fs = 250,
  scale = (8388607 * 24) / 4500000
export type Settings = {
  loss: number
  crc: number
  ppm: number
  gain: number
  line: number
}
export function checksum(b: Uint8Array) {
  let c = 65535
  for (const byte of b) {
    c ^= byte << 8
    for (let k = 0; k < 8; k++)
      c = ((c << 1) ^ (c & 32768 ? 0x1021 : 0)) & 65535
  }
  return c
}
export function encode(
  seq: number,
  time: number,
  counts: number[],
  flags = 0,
  mask = 0,
  imu = Array(6).fill(0),
  aux = 0,
) {
  if (counts.length !== 32 || imu.length !== 6) throw Error('frame dimensions')
  const b = new Uint8Array(128),
    v = new DataView(b.buffer)
  b.set([170, 85, 17, flags])
  v.setUint32(4, seq, true)
  v.setUint32(8, time, true)
  v.setUint32(12, mask, true)
  counts.forEach((x, j) => {
    if (!Number.isInteger(x) || x < -8388608 || x > 8388607)
      throw RangeError('int24')
    b.set([x >> 16, x >> 8, x], 16 + j * 3)
  })
  imu.forEach((x, j) => v.setInt16(112 + j * 2, x, true))
  v.setUint16(124, aux, true)
  v.setUint16(126, checksum(b.subarray(0, 126)), true)
  return b
}
export function decode(b: Uint8Array) {
  if (b.length !== 128 || b[0] !== 170 || b[1] !== 85 || b[2] !== 17)
    return null
  const v = new DataView(b.buffer, b.byteOffset, 128)
  if (checksum(b.subarray(0, 126)) !== v.getUint16(126, true)) return null
  return {
    seq: v.getUint32(4, true),
    time: v.getUint32(8, true),
    flags: b[3],
    mask: v.getUint32(12, true),
    counts: Array.from({ length: 32 }, (_, j) => v.getInt32(16 + j * 3) >> 8),
    imu: Array.from({ length: 6 }, (_, j) => v.getInt16(112 + j * 2, true)),
    aux: v.getUint16(124, true),
  }
}
export class Stream {
  tail = new Uint8Array(0)
  rejected = 0
  push(chunk: Uint8Array) {
    const b = new Uint8Array(this.tail.length + chunk.length)
    b.set(this.tail)
    b.set(chunk, this.tail.length)
    let i = 0
    const frames = []
    while (i + 128 <= b.length) {
      if (b[i] !== 170 || b[i + 1] !== 85 || b[i + 2] !== 17) {
        i++
        continue
      }
      const frame = decode(b.subarray(i, i + 128))
      if (frame) {
        frames.push(frame)
        i += 128
      } else {
        this.rejected++
        i++
      }
    }
    this.tail = b.slice(i)
    return frames
  }
}
export const delta = (a: number, b: number) => (a - b) >>> 0
// Fixed permutation keeps loss and corruption disjoint across slider changes.
const order = Array.from({ length: N }, (_, i) => i)
let seed = 20261218
for (let i = N - 1; i > 0; i--) {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  const j = seed % (i + 1)
  ;[order[i], order[j]] = [order[j], order[i]]
}
export function capture(p: Settings) {
  const stream = new Stream(),
    wire = new Uint8Array(N * 128)
  let used = 0
  const rows = order.map((rank, i) => {
    const phase = (2 * Math.PI * i) / fs
    const clean = Array.from(
      { length: 32 },
      (_, c) =>
        28 * Math.sin((8 + (c % 8) * 1.5) * phase + c * 0.25) +
        6 * Math.sin((19 + (c % 4) * 2) * phase),
    )
    const counts = clean.map((x) =>
      Math.max(
        -8388608,
        Math.min(
          8388607,
          Math.round((x + p.line * Math.sin(50 * phase)) * scale * p.gain),
        ),
      ),
    )
    const status =
      rank < p.loss * 10 ? 'lost' : rank >= N - p.crc * 10 ? 'crc' : 'ok'
    if (status !== 'lost') {
      const b = encode(i, Math.round(i * 4000 * (1 + p.ppm / 1e6)), counts)
      if (status === 'crc') b[17] ^= 1
      wire.set(b, used)
      used += 128
    }
    return {
      clean,
      status,
      time: NaN,
      values: [] as number[],
      clip: [] as boolean[],
    }
  })
  for (let i = 0; i < used; i += 371) {
    for (const frame of stream.push(
      wire.subarray(i, Math.min(used, i + 371)),
    )) {
      const r = rows[frame.seq]
      r.time = frame.time
      r.values = frame.counts.map((x) => x / scale / p.gain)
      r.clip = frame.counts.map((x) => x === 8388607 || x === -8388608)
    }
  }
  const valid = rows.filter((r) => r.values.length)
  const first = rows.indexOf(valid[0]),
    last = rows.indexOf(valid.at(-1)!)
  const drift = delta(rows[last].time, rows[first].time) - 4000 * (last - first)
  return {
    rows,
    drift,
    valid: valid.length,
    lost: N - used / 128,
    crc: used / 128 - valid.length,
    wire: wire.slice(0, used),
  }
}
export function notch(xs: number[]) {
  const w = (2 * Math.PI * 50) / fs,
    a = Math.sin(w) / 40,
    c = 2 * Math.cos(w)
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  return xs.map((x) => {
    if (!Number.isFinite(x)) {
      x1 = x2 = y1 = y2 = 0
      return NaN
    }
    const y = (x - c * x1 + x2 + c * y1 - (1 - a) * y2) / (1 + a)
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  })
}
// One-sided Hann periodogram. Keep the sample grid, zero weight missing data.
export function psd(xs: number[]) {
  let energy = 0
  const x = xs.map((v, i) => {
    if (!Number.isFinite(v)) return 0
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (xs.length - 1))
    energy += w * w
    return v * w
  })
  return Array.from({ length: xs.length / 2 + 1 }, (_, k) => {
    const a = (2 * Math.PI * k) / x.length,
      cos = Math.cos(a),
      sin = Math.sin(a)
    let re = 0,
      im = 0
    for (const v of x) {
      const r = re * cos - im * sin + v
      im = im * cos + re * sin
      re = r
    }
    return (
      10 *
      Math.log10(
        Math.max(
          1e-12,
          ((re * re + im * im) * (k === 0 || k === x.length / 2 ? 1 : 2)) /
            (energy * fs),
        ),
      )
    )
  })
}
export type Run = ReturnType<typeof capture>
export function csv(run: Run, p: Settings) {
  return [
    'seq,nominal_us,device_us,status,loss_pct,crc_pct,clock_ppm,extra_gain,line_uv,rail_mask_hex,' +
      Array.from({ length: 32 }, (_, i) => 'ch' + (i + 1) + '_uv').join(','),
    ...run.rows.map((r, i) =>
      [
        i,
        i * 4000,
        r.time || (r.time === 0 ? 0 : ''),
        r.status,
        p.loss,
        p.crc,
        p.ppm,
        p.gain,
        p.line,
        r.values.length
          ? '0x' +
            (r.clip.reduce((m, b, j) => m | (+b << j), 0) >>> 0).toString(16)
          : '',
        ...Array.from({ length: 32 }, (_, j) => r.values[j]?.toFixed(6) ?? ''),
      ].join(','),
    ),
  ].join('\r\n')
}
