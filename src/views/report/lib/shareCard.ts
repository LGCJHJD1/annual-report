import type {Report, RankItem} from '../../../report/derive.ts'
import {formatDuration, formatPlays} from '../../../report/derive.ts'

const WIDTH = 1080
const HEIGHT = 1440

function hashString(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function paletteFor(seed: string): [string, string, string] {
  const hash = hashString(seed)
  const hue = hash % 360
  const second = (hue + 45 + (hash % 80)) % 360
  const third = (hue + 180) % 360
  return [`hsl(${hue} 85% 62%)`, `hsl(${second} 80% 48%)`, `hsl(${third} 75% 36%)`]
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let clipped = text
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1)
  }
  return `${clipped}…`
}

function drawArtwork(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  seed: string,
  glyph: string,
  circle = false
): void {
  const [first, second, third] = paletteFor(seed)
  const gradient = ctx.createLinearGradient(x, y, x + size, y + size)
  gradient.addColorStop(0, first)
  gradient.addColorStop(0.55, second)
  gradient.addColorStop(1, third)
  ctx.save()
  if (circle) {
    ctx.beginPath()
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
    ctx.closePath()
  } else {
    roundedRect(ctx, x, y, size, size, size * 0.12)
  }
  ctx.fillStyle = gradient
  ctx.fill()
  ctx.clip()

  ctx.globalAlpha = 0.28
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(x + size * 0.8, y + size * 0.18, size * 0.36, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.16
  ctx.fillStyle = '#000000'
  ctx.beginPath()
  ctx.arc(x + size * 0.18, y + size * 0.88, size * 0.42, 0, Math.PI * 2)
  ctx.fill()

  ctx.globalAlpha = 0.92
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  ctx.font = `700 ${Math.round(size * 0.44)}px "Noto Serif SC", "Songti SC", Georgia, serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(glyph.slice(0, 1).toUpperCase() || '♪', x + size / 2, y + size / 2 + size * 0.02)
  ctx.restore()
}

function drawTrackRow(
  ctx: CanvasRenderingContext2D,
  item: RankItem,
  label: string,
  y: number,
  accent: string
): void {
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = '500 26px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(label, 84, y)

  drawArtwork(ctx, 84, y + 26, 176, item.id + item.label, item.label, label.includes('歌手'))

  ctx.fillStyle = '#ffffff'
  ctx.font = '700 48px "PingFang SC", "Microsoft YaHei", sans-serif'
  const title = fitText(ctx, item.label, 620)
  ctx.fillText(title, 300, y + 102)

  ctx.fillStyle = 'rgba(255,255,255,0.68)'
  ctx.font = '400 28px "PingFang SC", "Microsoft YaHei", sans-serif'
  const detail = label.includes('歌手')
    ? `播放占比 ${Math.round(item.share * 100)}% · ${formatDuration(item.durationMs)}`
    : `${item.plays > 0 ? `播放 ${formatPlays(item.plays)} 次` : '常听曲目'} · ${formatDuration(item.durationMs)}`
  ctx.fillText(fitText(ctx, detail, 660), 300, y + 156)

  ctx.fillStyle = accent
  ctx.font = '700 26px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText('#1', 300, y + 204)
}

export async function renderShareCard(report: Report): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前环境不支持 Canvas')

  const background = ctx.createLinearGradient(0, 0, WIDTH * 0.4, HEIGHT)
  background.addColorStop(0, '#08050f')
  background.addColorStop(0.48, '#1a0a32')
  background.addColorStop(1, '#3a1050')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  const glow = (cx: number, cy: number, radius: number, color: string) => {
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
    gradient.addColorStop(0, color)
    gradient.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)
  }
  glow(900, 180, 520, 'rgba(255, 92, 138, 0.42)')
  glow(150, 620, 480, 'rgba(120, 92, 255, 0.35)')
  glow(940, 1210, 520, 'rgba(255, 176, 84, 0.24)')

  // 右上角唱片与轨道圆环
  const discX = 946
  const discY = 188
  ctx.save()
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'
  ctx.lineWidth = 2
  for (const radius of [150, 178]) {
    ctx.beginPath()
    ctx.arc(discX, discY, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(discX, discY, 112, 0, Math.PI * 2)
  ctx.fillStyle = '#170b28'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'
  ctx.lineWidth = 2
  ctx.stroke()
  for (let radius = 24; radius < 108; radius += 11) {
    ctx.beginPath()
    ctx.arc(discX, discY, radius, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  const labelGradient = ctx.createLinearGradient(discX - 44, discY - 44, discX + 44, discY + 44)
  labelGradient.addColorStop(0, '#ff7aa2')
  labelGradient.addColorStop(1, '#8f7dff')
  ctx.beginPath()
  ctx.arc(discX, discY, 42, 0, Math.PI * 2)
  ctx.fillStyle = labelGradient
  ctx.fill()
  ctx.beginPath()
  ctx.arc(discX, discY, 9, 0, Math.PI * 2)
  ctx.fillStyle = '#120a1e'
  ctx.fill()
  ctx.restore()

  // 星点
  ctx.save()
  const sparks: [number, number, number][] = [
    [120, 172, 3], [420, 132, 2], [640, 210, 2.5], [286, 452, 2],
    [760, 512, 2.5], [990, 640, 2], [170, 720, 2], [880, 900, 2.5]
  ]
  for (const [x, y, r] of sparks) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.fill()
  }
  ctx.restore()

  ctx.save()
  ctx.globalAlpha = 0.08
  ctx.fillStyle = '#ffffff'
  ctx.font = '800 520px "PingFang SC", sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText(String(report.year), WIDTH - 40, 470)
  ctx.restore()

  ctx.fillStyle = 'rgba(255,255,255,0.62)'
  ctx.font = '600 28px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'left'
  ctx.fillText(`BILIMUSIC · ${report.year} 年度听歌报告`, 84, 120)

  ctx.fillStyle = 'rgba(255,255,255,0.78)'
  ctx.font = '400 32px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText('这一年，你一共听了', 84, 218)

  const hours = report.totalDurationMs / 3_600_000
  const bigNumber = hours >= 1 ? Math.round(hours).toString() : Math.max(1, Math.round(report.totalDurationMs / 60_000)).toString()
  const unit = hours >= 1 ? '小时' : '分钟'
  ctx.fillStyle = '#ffffff'
  ctx.font = '800 152px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(bigNumber, 78, 382)
  const numberWidth = ctx.measureText(bigNumber).width
  ctx.fillStyle = '#ffb454'
  ctx.font = '700 46px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(unit, 78 + numberWidth + 18, 372)

  const stats: [string, string][] = [
    [report.playsKnown ? formatPlays(report.totalPlays) : '—', '次播放'],
    [`${report.activeDays}`, '天有听歌'],
    [`${report.longestStreak}`, '天最长连续']
  ]
  stats.forEach(([value, caption], index) => {
    const x = 84 + index * 312
    ctx.fillStyle = '#ffffff'
    ctx.font = '700 58px "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(value, x, 488)
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = '400 26px "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(caption, x, 528)
  })

  ctx.fillStyle = 'rgba(255,255,255,0.14)'
  ctx.fillRect(84, 570, WIDTH - 168, 2)

  const topTrack = report.topTracks[0]
  if (topTrack) {
    drawTrackRow(ctx, topTrack, '年度单曲', 612, '#ff7aa2')
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = '500 30px "PingFang SC", sans-serif'
    ctx.fillText('年度单曲 · 暂无足够排行数据', 84, 650)
  }

  const topArtist = report.topArtists[0]
  if (topArtist) {
    drawTrackRow(ctx, topArtist, '年度歌手', 882, '#8f7dff')
  }

  ctx.fillStyle = 'rgba(255,255,255,0.14)'
  ctx.fillRect(84, 1104, WIDTH - 168, 2)

  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = '500 26px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText('你的年度关键词', 84, 1162)

  ctx.fillStyle = '#ffffff'
  ctx.font = '800 68px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(report.persona.title, 84, 1244)

  ctx.fillStyle = 'rgba(255,255,255,0.68)'
  ctx.font = '400 28px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillText(fitText(ctx, report.persona.subtitle, 900), 84, 1294)

  let chipX = 84
  report.persona.tags.forEach(tag => {
    ctx.font = '600 24px "PingFang SC", "Microsoft YaHei", sans-serif'
    const chipWidth = ctx.measureText(tag).width + 44
    ctx.fillStyle = 'rgba(255,255,255,0.12)'
    roundedRect(ctx, chipX, 1322, chipWidth, 46, 23)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.86)'
    ctx.fillText(tag, chipX + 22, 1353)
    chipX += chipWidth + 14
  })

  ctx.fillStyle = 'rgba(255,255,255,0.36)'
  ctx.font = '400 22px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText('数据来自 BiliMusic 本账号听歌统计', WIDTH - 84, 1392)

  const blob = await new Promise<Blob | null>(resolve => {
    if (typeof canvas.toBlob === 'function') canvas.toBlob(result => resolve(result), 'image/png')
    else resolve(null)
  })
  if (blob) return new Uint8Array(await blob.arrayBuffer())

  const dataUrl = canvas.toDataURL('image/png')
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}
