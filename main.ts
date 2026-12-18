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
let en = false,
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
}
function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'WebDAQ-synthetic.' + name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
el('csv').onclick = () =>
  save(new Blob([csv(run, p)], { type: 'text/csv' }), 'csv')
el('bin').onclick = () => save(new Blob([run.wire]), 'bin')
ui()
window.onresize = draw
setInterval(() => {
  if (playing && !document.hidden) {
    el('seek').value = String(
      +el('seek').value >= 750 ? 0 : Math.min(750, +el('seek').value + 10),
    )
    wave()
  }
}, 40)
