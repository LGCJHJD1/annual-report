import {decodeSdkValue} from '@bilimusic/plugin-sdk'
import type {RawReport, RawStatRow} from '../../report/types.ts'

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

function mockArtwork(label: string, hue: number): string {
  const glyph = (label || '♪').slice(0, 1).replace(/[<&>]/g, '')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 85% 64%)"/><stop offset="0.55" stop-color="hsl(${(hue + 55) % 360} 80% 50%)"/><stop offset="1" stop-color="hsl(${(hue + 180) % 360} 74% 38%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="230" cy="70" r="90" fill="rgba(255,255,255,0.28)"/><circle cx="50" cy="260" r="110" fill="rgba(0,0,0,0.18)"/><text x="150" y="180" text-anchor="middle" font-family="Georgia,serif" font-size="112" font-weight="700" fill="rgba(255,255,255,0.92)">${glyph}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function buildMockReport(year: number): RawReport {
  const random = mulberry32(year * 7919 + 17)
  const days: RawStatRow[] = []
  const start = Date.UTC(year, 0, 1)
  const totalDays = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365
  for (let index = 0; index < totalDays; index += 1) {
    const date = new Date(start + index * 86_400_000)
    const iso = `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
    const seasonal = Math.round(9 + 7 * Math.sin(index / 13) + 5 * Math.cos(index / 31))
    let plays = Math.max(0, Math.round(seasonal + random() * 13))
    const skipDay = index % 29 === 0 || (index > 208 && index < 216)
    if (skipDay) plays = 0
    const minutesPerPlay = 2.9 + random() * 1.3
    days.push({
      id: iso,
      plays,
      durationMs: Math.round(plays * minutesPerPlay * 60_000)
    })
  }

  const trackDefs: [string, number][] = [
    ['晴天', 214],
    ['小星星', 168],
    ['夜曲', 141],
    ['稻香', 126],
    ['平凡之路', 109],
    ['起风了', 95],
    ['后来', 84],
    ['光年之外', 72],
    ['海阔天空', 66],
    ['七里香', 58]
  ]
  const tracks: RawStatRow[] = trackDefs.map(([label, plays], index) => ({
    id: `mock-track-${index}`,
    label,
    plays,
    durationMs: Math.round(plays * (3.2 + random() * 1.8) * 60_000),
    artworkUrl: mockArtwork(label, index * 37)
  }))

  const artistDefs: [string, number][] = [
    ['周杰伦', 520],
    ['邓紫棋', 232],
    ['五月天', 188],
    ['陈奕迅', 151],
    ['孙燕姿', 120],
    ['朴树', 96],
    ['林俊杰', 84],
    ['王菲', 72],
    ['薛之谦', 63],
    ['毛不易', 55]
  ]
  const artists: RawStatRow[] = artistDefs.map(([label, plays], index) => ({
    id: `mock-artist-${index}`,
    label,
    plays,
    durationMs: Math.round(plays * (3.8 + random() * 0.9) * 60_000)
  }))

  const monthArtistPattern = [0, 0, 0, 1, 0, 2, 0, 3, 0, 0, 0, 0]
  const monthlyArtists = monthArtistPattern.map((artistIndex, index) => {
    const artist = artists[artistIndex]
    return {
      month: index + 1,
      artist: {
        ...artist,
        plays: Math.max(1, Math.round((artist.plays ?? 0) / 8 + (index % 3) * 2)),
        durationMs: Math.round(artist.durationMs / 8)
      }
    }
  })

  const seasonTracks = [
    {season: 'spring' as const, track: tracks[0]},
    {season: 'summer' as const, track: tracks[1]},
    {season: 'autumn' as const, track: tracks[2]},
    {season: 'winter' as const, track: tracks[3]}
  ]

  const seasonProfiles = [
    {season: 'spring' as const, trackCount: 62, artistCount: 28, topTrackShare: 0.08, topArtistShare: 0.12},
    {season: 'summer' as const, trackCount: 18, artistCount: 9, topTrackShare: 0.32, topArtistShare: 0.25},
    {season: 'autumn' as const, trackCount: 12, artistCount: 7, topTrackShare: 0.15, topArtistShare: 0.42},
    {season: 'winter' as const, trackCount: 9, artistCount: 4, topTrackShare: 0.12, topArtistShare: 0.3}
  ]

  const totalDayDuration = days.reduce((sum, day) => sum + day.durationMs, 0)
  const unmatchedArtist = {
    id: 'artist:unknown',
    plays: 48,
    durationMs: Math.round(totalDayDuration * 0.03)
  }

  const previousArtistIds = [
    'mock-artist-1',
    'mock-artist-2',
    'mock-artist-3',
    'mock-artist-0',
    'mock-artist-4',
    'mock-artist-5',
    'mock-artist-6',
    'mock-artist-7',
    'mock-artist-8',
    'mock-artist-9'
  ]

  const selfSnapshot = {
    startDay: `${year}-03-01`,
    endDay: `${year}-12-27`,
    activeDays: 287,
    totalDurationMs: 86 * 3_600_000,
    totalPlays: 1240,
    topTracks: tracks.slice(0, 5).map((item, index) => ({
      label: item.label ?? `曲目 ${index + 1}`,
      artist: artists[index]?.label,
      plays: item.plays ?? 0,
      durationMs: item.durationMs,
      artworkUrl: item.artworkUrl
    })),
    topArtists: artists.slice(0, 5).map(item => ({
      label: item.label ?? '未知歌手',
      plays: item.plays ?? 0,
      durationMs: item.durationMs
    }))
  }

  const downloadArtists = artists.slice(0, 5).map((item, index) => ({
    label: item.label ?? '未知歌手',
    songs: Math.max(1, Math.round((item.plays ?? 1) / 45)),
    durationMs: Math.round(item.durationMs * 0.4)
  }))

  return {
    year,
    summary: [],
    days,
    tracks,
    artists,
    selfSnapshot,
    downloadArtists,
    monthlyArtists,
    seasonTracks,
    seasonProfiles,
    previousArtistIds,
    unmatchedArtist,
    warnings: ['浏览器预览模式：当前展示的是模拟数据；真实听歌记录需在 BiliMusic 客户端中运行插件读取']
  }
}

function pngDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], {type: 'image/png'})
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export function installMockHost(): void {
  const cache = new Map<number, RawReport>()
  const reportFor = (year: number): RawReport => {
    let report = cache.get(year)
    if (!report) {
      report = buildMockReport(year)
      cache.set(year, report)
    }
    return JSON.parse(JSON.stringify(report)) as RawReport
  }

  const currentYear = new Date(Date.now() + SHANGHAI_OFFSET_MS).getUTCFullYear()

  const bridge = {
    async request(method: string, rawArgs: unknown): Promise<unknown> {
      const args = decodeSdkValue(rawArgs) as unknown[]
      if (method === 'context') {
        const slideParam = Number(new URLSearchParams(window.location.search).get('slide'))
        return {
          initialState: {year: currentYear},
          appearance: {
            theme: 'default',
            mode: 'dark',
            reducedMotion: false,
            variables: {}
          },
          ...(Number.isInteger(slideParam) && slideParam > 0 ? {position: {index: slideParam}} : {})
        }
      }
      if (method === 'savePosition') return null
      if (method === 'request') {
        const action = String(args[0] ?? '')
        const payload = (args[1] ?? {}) as {year?: number; bytes?: Uint8Array; filename?: string}
        if (action === 'load') {
          const year = typeof payload.year === 'number' ? payload.year : currentYear
          const report = reportFor(year)
          if (new URLSearchParams(window.location.search).has('clean')) report.warnings = []
          return report
        }
        if (action === 'exportImage') {
          const bytes = payload.bytes
          if (!(bytes instanceof Uint8Array)) throw new Error('缺少分享图片数据')
          const filename = payload.filename || `BiliMusic-年度听歌报告-${payload.year ?? currentYear}.png`
          pngDownload(bytes, filename)
          return {saved: true, name: filename}
        }
        if (action === 'copyImage') {
          const bytes = payload.bytes
          if (!(bytes instanceof Uint8Array)) throw new Error('缺少分享图片数据')
          if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
            const error = new Error('当前浏览器不支持复制图片，请使用“保存分享长图”') as Error & {code?: string}
            error.code = 'unsupported'
            throw error
          }
          const blob = new Blob([bytes as BlobPart], {type: 'image/png'})
          await navigator.clipboard.write([new ClipboardItem({'image/png': blob})])
          return {copied: true}
        }
      }
      return null
    },
    subscribe(): () => void {
      return () => {}
    }
  }

  ;(window as unknown as {__bilimusicPluginView?: unknown}).__bilimusicPluginView = bridge
}
