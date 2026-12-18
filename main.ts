import './style.css'
import { capture, csv, notch, psd, N, type Settings } from './core'
const el = (id: string) => document.getElementById(id) as HTMLInputElement
const clean = { loss: 0, crc: 0, ppm: 0, gain: 1, line: 0 }
const presets: [string, string, Settings][] = [
  ['基线', 'Clean', clean],
  ['丢包 1%', '1% loss', { ...clean, loss: 1 }],
  ['工频干扰', 'Mains', { ...clean, line: 35 }],
  ['混合故障', 'Mixed', { loss: 1, crc: 0.5, ppm: 500, gain: 5000, line: 16 }],
]
let p = { ...presets[3][2] },
  run = capture(p)
let en = new URLSearchParams(location.search).get('lang') === 'en',
  playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
const t = (zh: string, english: string) => (en ? english : zh)
const knobs: [
  keyof Settings,
  string,
  string,
  number,
  number,
  number,
  string,
  string,
  string,
][] = [
  [
    'loss',
    '丢包率',
    'Packet loss',
    0,
    10,
    0.1,
    '%',
    '发出前移除整帧',
    'Remove whole frames',
  ],
  [
    'crc',
    'CRC 错包率',
    'CRC faults',
    0,
    5,
    0.1,
    '%',
    '校验后翻转一个载荷位',
    'Flip one payload bit after CRC',
  ],
  [
    'ppm',
    '时钟漂移',
    'Clock drift',
    -2000,
    2000,
    50,
    ' ppm',
    '设备时间戳相对标称时钟',
    'Timestamp clock vs nominal',
  ],
  [
    'gain',
    '前端增益',
    'Extra gain',
    1,
    10000,
    1,
    '×',
    '放大至 ADC 满量程后削顶',
    'Clip at the ADC rails',
  ],
  [
    'line',
    '工频幅度',
    'Mains amplitude',
    0,
    60,
    1,
    ' µV',
    '全通道叠加 50 Hz 正弦波',
    'Add 50 Hz to all channels',
  ],
]
function ui() {
  el('series').setAttribute('href', 'https://surnamemei.github.io/groundinglab/series/?lang=' + t('zh', 'en'))
  document.documentElement.lang = en ? 'en' : 'zh-CN'
  document.querySelectorAll<HTMLElement>('[data-en]').forEach((a) => {
    a.dataset.zh ??= a.textContent!
    a.textContent = t(a.dataset.zh, a.dataset.en!)
  })
  el('lang').textContent = t('EN', '中文')
  el('presets').replaceChildren()
  presets.forEach(([zh, english, preset]) => {
    const b = document.createElement('button')
    b.textContent = t(zh, english)
    b.onclick = () => {
      p = { ...preset }
      el('filter').checked = false
      refresh()
    }
    el('presets').append(b)
  })
  el('knobs').innerHTML = knobs
    .map(
      ([id, z, e, min, max, step, , a, b]) =>
        '<label for="' +
        id +
        '"><output id="o' +
        id +
        '"></output>' +
        t(z, e) +
        '<input type="range" id="' +
        id +
        '" min="' +
        min +
        '" max="' +
        max +
        '" step="' +
        step +
        '"><em>' +
        t(a, b) +
        '</em></label>',
    )
    .join('')
  for (const [id] of knobs)
    el(id).oninput = () => {
      p[id] = +el(id).value
      refresh()
    }
  playLabel()
  refresh()
}
const ch = (i: number) => 'CH' + String(i + 1).padStart(2, '0')
for (let i = 0; i < 32; i++) {
  el('channel').append(new Option(ch(i), String(i)))
  if (i % 4 === 0)
    el('bank').append(
      new Option(ch(i) + '–' + String(i + 4).padStart(2, '0'), String(i)),
    )
}
let data: number[][] = []
function refresh() {
  for (const [id, , , , , , unit] of knobs) {
    el(id).value = String(p[id])
    el('o' + id).textContent = p[id] + unit
  }
  document
    .querySelectorAll('#presets button')
    .forEach((b, i) =>
      b.setAttribute(
        'aria-pressed',
        String(knobs.every(([id]) => p[id] === presets[i][2][id])),
      ),
    )
  run = capture(p)
  const rails = run.rows.reduce((s, r) => s + r.clip.filter(Boolean).length, 0)
  el('metrics').innerHTML = [
    [t('有效帧', 'Valid frames'), run.valid + ' / ' + N, ''],
    [t('丢包', 'Lost'), run.lost, run.lost ? 'loss' : ''],
    [t('校验失败', 'CRC rejects'), run.crc, run.crc ? 'crc' : ''],
    [
      t('累计时差', 'Clock offset'),
      (run.drift > 0 ? '+' : '') + run.drift + ' µs',
      '',
    ],
    [
      t('全通道触顶率', 'At rail'),
      ((100 * rails) / run.valid / 32).toFixed(2) + '%',
      rails ? 'clip' : '',
    ],
  ]
    .map(
      ([k, v, c]) => '<div class="' + c + '">' + k + '<b>' + v + '</b></div>',
    )
    .join('')
  el('hint').textContent = el('filter').checked
    ? t(
        '观察 50 Hz 功率。缺口会重置滤波器，短段可能残留工频。',
        'Watch the 50 Hz bin. Gaps reset the notch, leaving transients.',
      )
    : rails
      ? t(
          '紫点标出触顶采样。调低前端增益，观察削平的波峰如何恢复。',
          'Purple dots mark clipped samples. Reduce gain to recover the peaks.',
        )
      : p.line
        ? t(
            '开启陷波，对比 50 Hz 功率。CSV 始终保留滤波前的值。',
            'Toggle the notch and compare 50 Hz power. CSV keeps unfiltered samples.',
          )
        : p.loss + p.crc
          ? t(
              '两种缺口都会中断波形。橙色帧没有到达，红色帧到达后被校验拒绝。',
              'Orange frames never arrived. Red frames arrived but failed CRC.',
            )
          : p.ppm
            ? t(
                '比较 CSV 的两列时间。波形按标称时钟绘制。',
                'Compare both CSV clocks. Plots use nominal time.',
              )
            : t(
                '选择丢包 1%，查看十个帧位消失后，频谱底部如何变化。',
                'Try 1% loss. Watch the spectral floor as ten frames disappear.',
              )
  data = Array.from({ length: 32 }, (_, j) => {
    const x = run.rows.map((r) => r.values[j] ?? NaN)
    return el('filter').checked ? notch(x) : x
  })
  draw()
}
const colors = ['#57e3c1', '#7ab9ff', '#ffcb77', '#c49aff']
function plot(id: string) {
  const c = document.getElementById(id) as HTMLCanvasElement
  const w = c.clientWidth,
    h = c.clientHeight,
    d = devicePixelRatio
  if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
    c.width = Math.round(w * d)
    c.height = Math.round(h * d)
  }
  const g = c.getContext('2d')!
  g.setTransform(d, 0, 0, d, 0, 0)
  g.clearRect(0, 0, w, h)
  g.font = '11px monospace'
  return { g, w, h }
}
function wave() {
  const { g, w, h } = plot('scope'),
    start = +el('seek').value,
    base = +el('bank').value
  const x = (i: number) => 42 + ((w - 46) * i) / 250
  const limit = el('filter').checked ? 140 : p.line > 10 ? 100 : 50
  g.fillStyle = '#203142'
  for (let i = 0; i <= 20; i++) g.fillRect(x(i * 12.5), 0, 1, h)
  for (let i = 0; i <= 8; i++) g.fillRect(42, (h * i) / 8, w - 42, 1)
  for (let i = 0; i < 250; i++) {
    const r = run.rows[start + i]
    if (r.status === 'ok') continue
    g.fillStyle = r.status === 'crc' ? '#ff788687' : '#ffb85b87'
    g.fillRect(x(i), 0, Math.max(2, (w - 46) / 250), h)
  }
  for (let j = 0; j < 4; j++) {
    const c = base + j,
      mid = (h * (j + 0.5)) / 4,
      y = (v: number) => mid - (v * h) / (8 * limit)
    g.fillStyle = colors[j]
    g.fillText(ch(c), 0, mid + 4)
    for (const ref of el('ref').checked ? [true, false] : [false]) {
      g.strokeStyle = ref ? '#94a6bf' : colors[j]
      g.setLineDash(ref ? [3, 4] : [])
      g.lineWidth = ref ? 1 : 1.6
      g.beginPath()
      let gap = true
      for (let i = 0; i < 250; i++) {
        const r = run.rows[i + start],
          v = ref ? r.clean[c] : data[c][i + start]
        if (!Number.isFinite(v)) {
          gap = true
          continue
        }
        if (gap) g.moveTo(x(i), y(v))
        else g.lineTo(x(i), y(v))
        gap = false
        if (!ref && r.clip[c]) {
          g.fillStyle = '#da91ff'
          g.fillRect(x(i) - 2, y(v) - 2, 4, 4)
        }
      }
      g.stroke()
    }
  }
  el('window').textContent =
    (start / 250).toFixed(2) +
    '–' +
    (start / 250 + 1).toFixed(2) +
    ' s · ±' +
    limit +
    ' µV'
  const a = plot('track')
  a.g.fillStyle = '#263748'
  a.g.fillRect(0, 0, a.w, a.h)
  a.g.fillStyle = '#356c68'
  a.g.fillRect((start * a.w) / N, 0, a.w / 4, a.h)
  run.rows.forEach((r, i) => {
    if (r.status === 'ok') return
    a.g.fillStyle = r.status === 'crc' ? '#ff7886' : '#ffb85b'
    a.g.fillRect((i * a.w) / N, 0, 2, a.h)
  })
}
function draw() {
  wave()
  const { g, w, h } = plot('spec'),
    c = +el('channel').value
  const x = (f: number) => 32 + ((w - 50) * f) / 125,
    y = (d: number) => 12 + ((h - 34) * (40 - Math.max(-80, d))) / 120
  g.textAlign = 'center'
  for (let i = -80; i <= 40; i += 30) {
    g.fillStyle = '#263746'
    g.fillRect(32, y(i), w - 48, 1)
    g.fillStyle = '#98acc1'
    g.fillText(String(i), 12, y(i) + 4)
  }
  for (let f = 0; f <= 125; f += 25) {
    g.fillStyle = f === 50 ? '#ffbb68' : '#98acc1'
    g.fillText(f === 125 ? '125' : String(f), x(f), h - 5)
    if (f === 50) g.fillRect(x(f), 12, 1, h - 33)
  }
  compare(c)
  const a = psd(data[c])
  const path = new Path2D()
  a.forEach((v, i) => path.lineTo(x(i / 4), y(v)))
  g.strokeStyle = colors[0]
  g.lineWidth = 1.4
  g.stroke(path)
  path.lineTo(x(125), y(-80))
  path.lineTo(x(0), y(-80))
  g.fillStyle = '#56e2bf26'
  g.fill(path)
  el('power').textContent = '50 Hz · ' + a[200].toFixed(1) + ' dB re 1 µV²/Hz'
}
function playLabel() {
  el('play').textContent = playing
    ? t('Ⅱ 暂停', 'Ⅱ Pause')
    : t('▶ 播放', '▶ Play')
}
el('play').onclick = () => {
  playing = !playing
  playLabel()
}
el('seek').oninput = () => {
  playing = false
  playLabel()
  wave()
}
el('ref').onchange = wave
el('filter').onchange = refresh
el('bank').onchange = () => {
  el('channel').value = el('bank').value
  draw()
}
el('channel').onchange = draw
el('reset').onclick = () => el('presets').querySelector('button')!.click()
el('lang').onclick = () => {
  en = !en
  ui()
  if (!el('inspector').hidden) diagnose()
  renderLive()
}
function save(blob: Blob, name: string, prefix = 'WebDAQ-synthetic') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = prefix + '.' + name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
el('csv').onclick = () =>
  save(new Blob([csv(run, p)], { type: 'text/csv' }), 'csv')
el('bin').onclick = () => save(new Blob([run.wire]), 'bin')

setInterval(() => {
  if (playing && !document.hidden && !el('sim').hidden) {
    el('seek').value = String(
      +el('seek').value >= 750 ? 0 : Math.min(750, +el('seek').value + 10),
    )
    wave()
  }
}, 40)
import { inspect, eventCsv, maxBytes, errors, type Report } from './inspect'
const baseline = capture(clean)
function compare(c: number) {
  const ideal = run.rows.map((r) => r.clean[c])
  const raw = run.rows.map((r) => r.values[c] ?? NaN)
  const series = [baseline.rows.map((r) => r.values[c]), raw, notch(raw)]
  const level = series.map((x) => psd(x)[200])
  const rows = [
    [
      t('指标', 'Metric'),
      t('基线', 'Clean'),
      t('注入后', 'Injected'),
      t('陷波后', 'Notched'),
    ],
    [
      t('覆盖率 %', 'Valid %'),
      '100.0',
      ...Array(2).fill((run.valid / 10).toFixed(1)),
    ],
    ['RMSE µV', ...series.map((x) => errors(x, ideal).toFixed(3))],
    ['50 Hz (dB)', ...level.map((x) => x.toFixed(1))],
  ]
  el('pairCh').textContent = ch(c)
  el('pair').innerHTML = rows
    .flatMap((row) =>
      row.map(
        (v, i) =>
          '<span class="' +
          (i === (el('filter').checked ? 3 : 2) ? 'on' : '') +
          '">' +
          v +
          '</span>',
      ),
    )
    .join('')
}
let report: Report | undefined,
  source = '',
  message = '',
  ticket = 0
const labels: Record<string, [string, string]> = {
  crc: ['CRC 候选失败', 'CRC reject'],
  gap: ['序号缺口', 'Sequence gaps'],
  duplicate: ['相邻重复', 'Duplicates'],
  jump: ['逆序或跳变', 'Reverse / jump'],
  clock: ['时间戳重复或逆行', 'Clock repeat / reversal'],
  rail: ['触顶采样', 'Rail hits'],
  tail: ['尾部字节', 'Trailing bytes'],
  valid: ['有效帧', 'Valid frames'],
  rest: ['未验证字节', 'Unverified bytes'],
  total: ['文件字节', 'Total bytes'],
}
function mode(file: boolean, live = false) {
  el('serialView').hidden = !live
  el('serialTab').setAttribute('aria-pressed', String(live))
  el('sim').hidden = file || live
  el('inspector').hidden = !file
  el('bin').hidden = el('csv').hidden = file || live
  el('analyze').setAttribute('aria-pressed', String(file))
  el('virtual').setAttribute('aria-pressed', String(!file && !live))
  if (live) renderLive()
  else if (file) diagnose()
  else draw()
}
let selected = -1
function diagnose() {
  const r = report
  const status: Record<string, string> = {
    size: t('超过 16 MiB 限制', 'Exceeds 16 MiB'),
    invalid: t('没有找到通过 CRC 的完整帧', 'No complete CRC-valid frames'),
    read: t('文件读取失败', 'Cannot read file'),
    demo: t('虚拟回放快照', 'Virtual replay snapshot'),
    busy: t('读取中…', 'Reading…'),
    dense: t('同步候选过密，已停止解析', 'Too many sync candidates'),
  }
  el('source').textContent = [source, status[message]]
    .filter(Boolean)
    .join(' · ')
  el('report').hidden = !r
  if (!r) return
  const values = {
    valid: r.frames.length,
    gap: r.gaps,
    crc: r.crc,
    duplicate: r.duplicates,
    jump: r.jumps,
    clock: r.clock,
    rail: r.rails,
    rest: r.unverified,
    tail: r.tail,
    total: r.bytes.length,
  }
  el('stats').innerHTML = Object.entries(values)
    .map(([k, v]) => '<div>' + t(...labels[k]) + '<b>' + v + '</b></div>')
    .join('')
  const kind = el('kind').value
  el('kind').replaceChildren(new Option(t('全部事件', 'All events'), ''))
  const counts = new Map<string, number>()
  for (const e of r.events) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1)
  for (const [k, n] of counts)
    el('kind').append(new Option(t(...labels[k]) + ' (' + n + ')', k))
  if (counts.has(kind)) el('kind').value = kind
  el('events').replaceChildren()
  if (!r.events.length)
    el('events').textContent = t(
      '未检测到上述异常',
      'No listed anomalies detected',
    )
  for (const e of r.events) {
    if (el('kind').value && e.kind !== el('kind').value) continue
    if (el('events').childElementCount >= 100) break
    const b = document.createElement('button')
    b.textContent =
      '@' + e.offset + ' · ' + t(...labels[e.kind]) + ' × ' + e.value
    b.onclick = () => {
      selected = Math.min(r.frames.length - 1, e.index)
      el('position').value = String(Math.max(0, e.index - 100))
      rawPlot()
    }
    el('events').append(b)
  }
  el('position').max = String(Math.max(0, r.frames.length - 250))
  rawPlot()
}
function rawPlot() {
  if (!report || el('inspector').hidden) return
  const { g, w, h } = plot('raw'),
    start = +el('position').value
  const frames = report.frames.slice(start, start + 250)
  const view = new DataView(report.bytes.buffer, report.bytes.byteOffset)
  const values = frames.map(
    (f) => view.getInt32(f.offset + 16 + 3 * +el('rawCh').value) >> 8,
  )
  const extent = Math.max(1, ...values.map(Math.abs))
  el('extent').textContent = '±' + extent
  el('range').textContent =
    '#' +
    (start + 1) +
    '–' +
    (start + frames.length) +
    ' / ' +
    report.frames.length +
    ' · SEQ ' +
    frames[0].seq +
    ' → ' +
    frames.at(-1)!.seq
  g.fillStyle = '#263746'
  for (let i = 1; i < 8; i++) g.fillRect(0, (h * i) / 8, w, 1)
  for (let i = 1; i < 10; i++) g.fillRect((w * i) / 10, 0, 1, h)
  g.beginPath()
  g.strokeStyle = '#56e2bf'
  g.lineWidth = 1.5
  frames.forEach((f, i) => {
    const x = 2 + ((w - 4) * i) / Math.max(1, frames.length - 1),
      y = h / 2 - (values[i] / extent) * (h / 2 - 8)
    if (f.breakBefore) {
      g.fillStyle = '#ffb85b'
      g.fillRect(x, 0, 1, h)
    }
    if (!i || f.breakBefore) g.moveTo(x, y)
    else g.lineTo(x, y)
    g.fillStyle = '#56e2bf'
    g.fillRect(x - 1, y - 1, 2, 2)
  })
  g.stroke()
  if (selected >= start && selected < start + frames.length) {
    const x =
      2 + ((w - 4) * (selected - start)) / Math.max(1, frames.length - 1)
    g.fillStyle = '#db9dff'
    g.fillRect(x - 1, 0, 2, h)
    el('range').textContent += ' · ◆ SEQ ' + report.frames[selected].seq
  }
}
el('kind').onchange = () => {
  selected = -1
  diagnose()
}
function analyze(bytes: Uint8Array) {
  selected = -1
  el('kind').value = ''
  el('position').value = '0'
  try {
    report = inspect(bytes)
    if (!report.frames.length) {
      report = undefined
      message = 'invalid'
    }
  } catch {
    report = undefined
    message = 'dense'
  }
  diagnose()
}
el('virtual').onclick = () => mode(false)
el('analyze').onclick = () => mode(true)
el('open').onclick = () => el('file').click()
el('example').onclick = () => {
  ticket++
  source = ''
  message = 'demo'
  analyze(run.wire)
}
el('file').onchange = async () => {
  const file = el('file').files?.[0]
  if (!file) return
  el('file').value = ''
  const id = ++ticket
  report = undefined
  source = file.name
  message = file.size > maxBytes ? 'size' : 'busy'
  diagnose()
  if (file.size > maxBytes) return
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (id === ticket) {
      message = ''
      analyze(bytes)
    }
  } catch {
    if (id === ticket) {
      message = 'read'
      diagnose()
    }
  }
}
el('eventsCsv').onclick = () => {
  if (report)
    save(
      new Blob([eventCsv(report)], { type: 'text/csv' }),
      'csv',
      'WebDAQ-events',
    )
}
for (let i = 0; i < 32; i++) el('rawCh').append(new Option(ch(i), String(i)))
el('rawCh').onchange = el('position').oninput = rawPlot
window.onresize = () =>
  !el('serialView').hidden
    ? renderLive()
    : el('sim').hidden
      ? rawPlot()
      : draw()
import { Receiver, demoPort, type Port, type State } from './live'
const rx = new Receiver()
const serial = (
  navigator as Navigator & { serial?: { requestPort(): Promise<Port> } }
).serial
const states: Record<State, [string, string]> = {
  idle: ['未连接', 'Idle'],
  selecting: ['选择串口中', 'Selecting'],
  opening: ['连接中', 'Opening'],
  reading: ['接收中', 'Receiving'],
  stopping: ['正在关闭', 'Closing'],
  stopped: ['已停止', 'Stopped'],
  lost: ['连接中断，请重连', 'Disconnected · retry'],
  cancelled: ['已取消选择', 'Selection cancelled'],
  error: [
    '连接失败，请检查端口与权限',
    'Open failed · check port and permissions',
  ],
  closeError: ['端口关闭失败，请检查连接', 'Close failed · check connection'],
}
function renderLive() {
  const status = rx.waiting
    ? t('等待数据', 'Waiting for data')
    : t(...states[rx.state])
  const name = (demo: boolean) =>
    demo ? t('模拟串口', 'Simulation') : t('硬件串口', 'Hardware')
  const active = rx.busy ? '● ' + name(rx.activeDemo) + ' · ' + status : ''
  if (el('active').textContent !== active) el('active').textContent = active
  if (el('serialView').hidden) return
  const m = rx.monitor,
    r = m.ring
  const baud = el('baud')
  const valid = baud.validity.valid && baud.valueAsNumber > 0
  baud.disabled = rx.busy
  el('connect').disabled = rx.busy || !serial || !valid
  el('retry').disabled = rx.busy || !rx.port || !valid
  el('stop').disabled = rx.state !== 'reading'
  el('demo').disabled = rx.busy
  el('liveSave').disabled = el('freeze').disabled = !r.length
  const stateText =
    status +
    (['error', 'lost'].includes(rx.state) && rx.error ? ' · ' + rx.error : '')
  if (el('state').textContent !== stateText) el('state').textContent = stateText
  el('unsupported').textContent = serial
    ? ''
    : t(
        '当前环境没有 Web Serial，可使用模拟串口。建议通过 localhost 或 HTTPS 在桌面 Chrome 打开。',
        'Web Serial unavailable. Use the simulator or desktop Chrome on localhost or HTTPS.',
      )
  el('bandwidth').textContent = valid
    ? t('普通 UART 理论上限 ', 'UART ceiling ') +
      (baud.valueAsNumber / 1280).toFixed(1) +
      t(
        ' 帧/秒 · 250 帧/秒至少需 320000 baud。USB 虚拟串口可能忽略此设置。',
        ' frames/s · 250 fps requires ≥320000 baud. USB virtual ports may ignore this setting.',
      )
    : t('请输入 1 到 12000000 的整数', 'Enter an integer from 1 to 12000000')
  el('origin').textContent = r.length
    ? name(rx.demo) +
      (rx.waiting ? t(' · 上次会话', ' · previous session') : '')
    : t('尚无数据', 'No bytes yet')
  el('fill').value = String(r.length)
  el('bufferInfo').textContent =
    r.length +
    ' / 1048576 B · ' +
    t('已覆盖 ', 'Overwritten ') +
    (r.total - r.length) +
    ' B'
  const stats = [
    [
      t('接收速率', 'RX rate'),
      (
        (rx.state === 'reading' && !rx.waiting ? m.bytesPerSecond : 0) / 1024
      ).toFixed(1) + ' KiB/s',
    ],
    [
      t('有效帧率', 'Valid fps'),
      (rx.state === 'reading' && !rx.waiting ? m.fps : 0).toFixed(1) + ' fps',
    ],
    [t('有效帧', 'Valid frames'), m.valid],
    [t('序号缺口', 'Sequence gaps'), m.gaps],
    [t('CRC 候选失败', 'CRC rejects'), m.parser.rejected],
  ]
  el('liveStats').innerHTML = stats
    .map(([k, v]) => '<div>' + k + '<b>' + v + '</b></div>')
    .join('')
  const { g, w, h } = plot('trace')
  const frames = m.samples,
    c = +el('liveCh').value
  const extent = Math.max(1, ...frames.map((f) => Math.abs(f.counts[c])))
  el('liveRange').textContent = frames.length ? '±' + extent : '—'
  el('liveSeq').textContent =
    (frames.length
      ? 'SEQ ' + frames[0].seq + ' → ' + frames.at(-1)!.seq + ' · '
      : '') +
    t('重复或跳变 ', 'Repeats / jumps ') +
    m.jumps +
    ' · RX ' +
    r.total +
    ' B'
  g.fillStyle = '#263746'
  for (let i = 1; i < 8; i++) g.fillRect(0, (h * i) / 8, w, 1)
  for (let i = 1; i < 10; i++) g.fillRect((w * i) / 10, 0, 1, h)
  g.beginPath()
  g.strokeStyle = '#56e2bf'
  g.lineWidth = 1.6
  frames.forEach((f, i) => {
    const x = 2 + ((w - 4) * i) / 249,
      y = h / 2 - (f.counts[c] / extent) * (h / 2 - 10)
    if (f.broken) {
      g.fillStyle = '#ffb85b'
      g.fillRect(x, 0, 1, h)
    }
    if (!i || f.broken) g.moveTo(x, y)
    else g.lineTo(x, y)
    g.fillStyle = '#56e2bf'
    g.fillRect(x - 1, y - 1, 2, 2)
  })
  g.stroke()
}
el('serialTab').onclick = () => mode(false, true)
for (let i = 0; i < 32; i++) el('liveCh').append(new Option(ch(i), String(i)))
el('liveCh').onchange = el('baud').oninput = renderLive
function start(select: () => Promise<Port>, demo = false) {
  void rx.start(select, el('baud').valueAsNumber, demo).finally(renderLive)
  renderLive()
}
el('demo').onclick = () => start(async () => demoPort(), true)
el('connect').onclick = () => start(() => serial!.requestPort())
el('retry').onclick = () => start(async () => rx.port!)
el('stop').onclick = () => {
  void rx.stop()
  renderLive()
}
el('liveSave').onclick = () =>
  save(
    new Blob([rx.monitor.ring.snapshot()]),
    'bin',
    rx.demo ? 'WebDAQ-demo' : 'WebDAQ-serial',
  )
el('freeze').onclick = () => {
  ticket++
  source = rx.demo ? 'WebDAQ · SIM' : 'WebDAQ · RX'
  message = ''
  mode(true)
  analyze(rx.monitor.ring.snapshot())
}
setInterval(() => {
  if (rx.state === 'reading' && !rx.waiting) rx.monitor.tick(performance.now())
  if (!document.hidden && rx.busy) renderLive()
}, 125)

ui()
function openRoute() {
  mode(location.hash === '#bin', location.hash === '#serial')
}
openRoute()
window.addEventListener('hashchange', openRoute)
