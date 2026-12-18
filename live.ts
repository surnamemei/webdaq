import { Stream, delta, encode } from './core.ts'

export class Ring {
  storage: Uint8Array
  total = 0
  constructor(size = 1024 * 1024) {
    this.storage = new Uint8Array(size)
  }
  get length() {
    return Math.min(this.total, this.storage.length)
  }
  write(bytes: Uint8Array) {
    const n = this.storage.length
    this.total += bytes.length
    const part = bytes.subarray(Math.max(0, bytes.length - n))
    const start = (this.total - part.length) % n
    this.storage.set(part.subarray(0, n - start), start)
    this.storage.set(part.subarray(n - start), 0)
  }
  snapshot() {
    const result = new Uint8Array(this.length)
    const start = (this.total - this.length) % this.storage.length
    const split = Math.min(this.length, this.storage.length - start)
    result.set(this.storage.subarray(start, start + split))
    result.set(this.storage.subarray(0, this.length - split), split)
    return result
  }
}

export class Monitor {
  ring = new Ring()
  parser = new Stream()
  valid = 0
  gaps = 0
  jumps = 0
  samples: { counts: number[]; seq: number; broken: boolean }[] = []
  lastTick: number
  lastBytes = 0
  lastFrames = 0
  bytesPerSecond = 0
  fps = 0
  constructor(now: number) {
    this.lastTick = now
  }
  push(bytes: Uint8Array) {
    this.ring.write(bytes)
    for (const f of this.parser.push(bytes)) {
      const prev = this.samples.at(-1)
      const step = prev ? delta(f.seq, prev.seq) : 1
      if (!step || step > 65536) this.jumps++
      else this.gaps += step - 1
      this.samples.push({ seq: f.seq, counts: f.counts, broken: step !== 1 })
      this.valid++
    }
    if (this.samples.length > 250)
      this.samples.splice(0, this.samples.length - 250)
  }
  tick(now: number) {
    const seconds = (now - this.lastTick) / 1000
    if (seconds < 1) return
    this.bytesPerSecond = (this.ring.total - this.lastBytes) / seconds
    this.fps = (this.valid - this.lastFrames) / seconds
    this.lastBytes = this.ring.total
    this.lastFrames = this.valid
    this.lastTick = now
  }
}

export interface Port {
  open(options: { baudRate: number; bufferSize: number }): Promise<void>
  readable: ReadableStream<Uint8Array> | null
  close(): Promise<void>
}
export type State =
  | 'idle'
  | 'selecting'
  | 'opening'
  | 'reading'
  | 'stopping'
  | 'stopped'
  | 'lost'
  | 'error'
  | 'cancelled'
  | 'closeError'
export class Receiver {
  state: State = 'idle'
  port?: Port
  reader?: ReadableStreamDefaultReader<Uint8Array>
  monitor = new Monitor(0)
  demo = false
  activeDemo = false
  waiting = false
  error = ''
  get busy() {
    return ['selecting', 'opening', 'reading', 'stopping'].includes(this.state)
  }
  async stop() {
    if (this.state !== 'reading') return
    this.state = 'stopping'
    try {
      await this.reader?.cancel()
    } catch {}
  }
  async start(select: () => Promise<Port>, baudRate: number, demo = false) {
    if (this.busy) return
    this.activeDemo = demo
    this.error = ''
    this.state = 'selecting'
    let port: Port | undefined,
      opened = false
    let outcome: State = 'lost'
    try {
      port = await select()
      if (!demo) this.port = port
      this.state = 'opening'
      await port.open({ baudRate, bufferSize: 65536 })
      opened = true
      if (!port.readable) throw Error('No readable stream')
      this.reader = port.readable.getReader()
      this.waiting = true
      const fresh = new Monitor(performance.now())
      this.state = 'reading'
      while (true) {
        const { done, value } = await this.reader.read()
        if (done) break
        if (value.length) {
          this.waiting = false
          fresh.push(value)
          this.monitor = fresh
          this.demo = demo
        }
      }
    } catch (e) {
      this.error = e instanceof Error ? e.name : 'Error'
      outcome =
        this.state === 'selecting' && this.error === 'NotFoundError'
          ? 'cancelled'
          : this.reader
            ? 'lost'
            : 'error'
    } finally {
      if ((this.state as State) === 'stopping') outcome = 'stopped'
      this.state = 'stopping'
      this.reader?.releaseLock()
      this.reader = undefined
      if (opened) {
        try {
          await port!.close()
        } catch {
          outcome = 'closeError'
        }
      }
      this.waiting = false
      this.state = outcome
    }
  }
}

// Synthetic source goes through the same reader, byte ring and parser as hardware.
export function demoPort(): Port {
  let timer: ReturnType<typeof setInterval>
  let seq = 0
  return {
    readable: null,
    async open() {
      this.readable = new ReadableStream({
        start(controller) {
          timer = setInterval(() => {
            if ((controller.desiredSize ?? 0) <= 0) return
            const chunk = new Uint8Array(128 * 10)
            let n = 0
            for (let j = 0; j < 10; j++, seq++) {
              if (seq % 100 === 40) continue
              const row = Array.from({ length: 32 }, (_, i) =>
                Math.round(
                  1500 *
                    Math.sin(
                      (2 * Math.PI * (8 + (i % 8)) * seq) / 250 + i / 3,
                    ) +
                    310 * Math.sin((2 * Math.PI * 50 * seq) / 250),
                ),
              )
              const b = encode(seq, seq * 4000, row)
              if (seq % 200 === 70) b[17] ^= 1
              chunk.set(b, n)
              n += 128
            }
            controller.enqueue(chunk.subarray(0, n))
          }, 40)
        },
        cancel() {
          clearInterval(timer)
        },
      })
    },
    async close() {
      clearInterval(timer)
      this.readable = null
    },
  }
}
