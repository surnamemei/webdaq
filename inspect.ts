import { decode, delta } from './core.ts'
export const maxBytes = 16 * 1024 * 1024
export function inspect(bytes: Uint8Array) {
  if (bytes.length > maxBytes) throw RangeError('size')
  const events: {
    kind: string
    offset: number
    value: number
    index: number
  }[] = []
  const frames: {
    seq: number
    time: number
    offset: number
    breakBefore: boolean
  }[] = []
  let crc = 0,
    gaps = 0,
    duplicates = 0,
    jumps = 0,
    clock = 0,
    rails = 0,
    end = 0
  const event = (kind: string, offset: number, value = 1) =>
    events.push({ kind, offset, value, index: frames.length })
  for (let i = 0; i + 128 <= bytes.length; ) {
    if (bytes[i] !== 170 || bytes[i + 1] !== 85 || bytes[i + 2] !== 17) {
      i++
      continue
    }
    const f = decode(bytes.subarray(i, i + 128))
    if (!f) {
      if (++crc > 150000) throw RangeError('dense')
      event('crc', i)
      i++
      continue
    }
    const prev = frames.at(-1)
    let breakBefore = i !== end
    if (prev) {
      const step = delta(f.seq, prev.seq),
        dt = delta(f.time, prev.time)
      if (step !== 1) breakBefore = true
      if (!step) {
        duplicates++
        event('duplicate', i)
      } else if (step > 65536) {
        jumps++
        event('jump', i)
      } else if (step > 1) {
        gaps += step - 1
        event('gap', i, step - 1)
      }
      if (!dt || dt >= 0x80000000) {
        clock++
        event('clock', i)
        breakBefore = true
      }
    }
    const hits = f.counts.filter((x) => x === 8388607 || x === -8388608).length
    if (hits) {
      rails += hits
      event('rail', i, hits)
    }
    frames.push({ seq: f.seq, time: f.time, offset: i, breakBefore })
    i += 128
    end = i
  }
  if (end < bytes.length) event('tail', end, bytes.length - end)
  return {
    bytes,
    frames,
    events,
    crc,
    gaps,
    duplicates,
    jumps,
    clock,
    rails,
    unverified: bytes.length - 128 * frames.length,
    tail: bytes.length - end,
  }
}
export type Report = ReturnType<typeof inspect>
export function eventCsv(r: Report) {
  return [
    'byte_offset,event,count_or_bytes',
    ...r.events.map((e) => [e.offset, e.kind, e.value].join(',')),
  ].join('\r\n')
}
export function errors(xs: number[], ideal: number[]) {
  let n = 0,
    s = 0
  xs.forEach((v, i) => {
    if (Number.isFinite(v)) {
      n++
      s += (v - ideal[i]) ** 2
    }
  })
  return n ? Math.sqrt(s / n) : NaN
}
