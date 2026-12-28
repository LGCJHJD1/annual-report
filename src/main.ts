import {PluginError} from '@bilimusic/plugin-sdk'
import type {Json, Sdk} from '@bilimusic/plugin-sdk'
import {registerCommands} from 'virtual:bmplugin/commands'
import {currentYear, loadYearReport, yearBounds} from './report/stats.ts'
import type {RawReport, RawStatRow, SelfSnapshot, SnapshotTrack} from './report/types.ts'
import {parseBilibiliSong} from './selfstats/parse.ts'
import {buildMetaLookup, buildSelfSnapshot} from './selfstats/model.ts'
import {loadAllSelfStatsBuckets, startSelfStatsTracker, type SelfStatsTracker} from './selfstats/tracker.ts'

const WRITE_CHUNK_BYTES = 512 * 1024
const ENTRY_SLOT_ID = 'annual-report-entry'
let tracker: SelfStatsTracker | null = null
let slotVisibilityCleanup: (() => void) | null = null

async function capabilityAvailable(sdk: Sdk, name: 'files.write' | 'clipboard.write'): Promise<boolean> {
  try {
    const info = await sdk.host.getInfo()
    const capability = info.capabilities[name]
    return capability ? capability.available : true
  } catch {
    return true
  }
}

function readYear(payload: unknown): number {
  const value = (payload as {year?: unknown} | null)?.year
  const max = currentYear() + 1
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 2000 || value > max) {
    return currentYear()
  }
  return value
}

function readBytes(payload: unknown): Uint8Array {
  const bytes = (payload as {bytes?: unknown} | null)?.bytes
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    throw new PluginError('invalid_argument', '缺少分享图片数据')
  }
  return bytes
}

function readFilename(payload: unknown, year: number): string {
  const name = (payload as {filename?: unknown} | null)?.filename
  if (typeof name === 'string' && /^[\w.\-\u4e00-\u9fa5]+$/.test(name) && name.toLowerCase().endsWith('.png')) {
    return name
  }
  return `BiliMusic-年度听歌报告-${year}.png`
}

type MetaLookup = Map<string, {song: string; artist: string; coverUrl?: string}>

function normalizeKey(value: string): string {
  return value.trim().toLowerCase()
}

function enrichTrackRow(row: RawStatRow, lookup: MetaLookup): void {
  const label = (row.label ?? '').trim()
  if (!label) return
  const known = lookup.get(normalizeKey(label))
  if (known) {
    if (known.song) row.label = known.song
    if (known.coverUrl) row.artworkUrl = known.coverUrl
  } else if (/[《》|｜]/u.test(label)) {
    // 宿主未匹配到曲目元数据时可能直接把视频标题作为歌名，这里用标题规则清洗
    const parsed = parseBilibiliSong({title: label, desc: '', uploader: '', tags: []})
    if (parsed.song) row.label = parsed.song
  }
}

function enrichArtistLabel(label: string): string {
  if (!/[《》|｜]/u.test(label)) return label
  const parsed = parseBilibiliSong({title: label, desc: '', uploader: '', tags: []})
  if (parsed.song && parsed.artists.length === 1) return parsed.artists[0]
  return label
}

function enrichReportWithSelfMeta(report: RawReport, lookup: MetaLookup): void {
  for (const row of report.tracks) enrichTrackRow(row, lookup)
  for (const row of report.artists) {
    if (row.label) row.label = enrichArtistLabel(row.label)
  }
  for (const entry of report.seasonTracks ?? []) {
    if (entry.track) enrichTrackRow(entry.track, lookup)
  }
  for (const point of report.monthlyArtists ?? []) {
    if (point.artist?.label) point.artist.label = enrichArtistLabel(point.artist.label)
  }
}

function enrichSnapshot(snapshot: SelfSnapshot, lookup: MetaLookup): void {
  for (const track of snapshot.topTracks) {
    const known = lookup.get(normalizeKey(track.label))
    if (known) {
      if (known.song) track.label = known.song
      if (known.artist && !track.artist) track.artist = known.artist
      if (known.coverUrl && !track.artworkUrl) track.artworkUrl = known.coverUrl
    }
  }
}

async function attachArtworkRefs(sdk: Sdk, report: RawReport): Promise<void> {
  const cache = new Map<string, string | undefined>()
  const apply = async (row: {artworkUrl?: string; artworkRef?: string}): Promise<void> => {
    if (!row.artworkUrl || row.artworkRef) return
    if (!cache.has(row.artworkUrl)) {
      try {
        const ref = await sdk.views.referenceArtwork({url: row.artworkUrl})
        cache.set(row.artworkUrl, typeof ref === 'string' ? ref : undefined)
      } catch {
        cache.set(row.artworkUrl, undefined)
      }
    }
    const ref = cache.get(row.artworkUrl)
    if (ref) row.artworkRef = ref
  }
  for (const row of report.tracks.slice(0, 40)) await apply(row)
  for (const entry of report.seasonTracks ?? []) {
    if (entry.track) await apply(entry.track)
  }
  for (const track of report.selfSnapshot?.topTracks ?? []) await apply(track as SnapshotTrack)
}

async function loadReport(sdk: Sdk, year: number): Promise<Json> {
  if (tracker) await tracker.flush()

  let snapshot: SelfSnapshot | null = null
  let lookup: MetaLookup = new Map()
  try {
    const buckets = await loadAllSelfStatsBuckets(sdk)
    snapshot = buildSelfSnapshot(buckets)
    lookup = buildMetaLookup(buckets)
  } catch {
    snapshot = null
  }

  // 年度主数据始终使用宿主统计（全年、跨端连续），自建记录单独展示
  const report = await loadYearReport(sdk, year)
  enrichReportWithSelfMeta(report, lookup)
  if (snapshot) {
    enrichSnapshot(snapshot, lookup)
    report.selfSnapshot = snapshot
  }
  try {
    await attachArtworkRefs(sdk, report)
  } catch {
    // 封面引用失败时页面回退渐变封面
  }
  const bounds = yearBounds(year)
  return {...report, range: bounds} as unknown as Json
}

async function publishEntryCard(sdk: Sdk): Promise<void> {
  try {
    await sdk.views.publishSlot(ENTRY_SLOT_ID, {
      title: '年度听歌报告',
      description: '回顾这一年，耳机里住着谁',
      label: '年度回顾',
      status: 'ready',
      action: {command: 'open-report'}
    })
  } catch {
    // 宿主未显示槽位或权限不可用时忽略
  }
}

export async function activate(sdk: Sdk): Promise<void> {
  registerCommands(sdk)
  void publishEntryCard(sdk)
  try {
    slotVisibilityCleanup = sdk.views.on('slotVisibilityChanged', event => {
      if (event.value?.visible) void publishEntryCard(sdk)
    })
  } catch {
    slotVisibilityCleanup = null
  }

  sdk.views.handle('report', {
    load: async payload => loadReport(sdk, readYear(payload)),

    exportImage: async payload => {
      const bytes = readBytes(payload)
      const filename = readFilename(payload, readYear(payload))
      if (!(await capabilityAvailable(sdk, 'files.write'))) {
        return {saved: false, unsupported: true}
      }
      const picked = await sdk.files.pick({
        mode: 'save',
        suggestedName: filename
      })
      const file = picked[0]
      if (!file) return {saved: false, cancelled: true}

      for (let offset = 0; offset < bytes.length; offset += WRITE_CHUNK_BYTES) {
        const chunk = bytes.slice(offset, offset + WRITE_CHUNK_BYTES)
        const last = offset + chunk.length >= bytes.length
        await sdk.files.write(file.file, chunk, {offset, commit: last})
      }
      await sdk.files.release(file.file)
      return {saved: true, name: file.name}
    },

    copyImage: async payload => {
      const bytes = readBytes(payload)
      if (!(await capabilityAvailable(sdk, 'clipboard.write'))) {
        return {copied: false, unsupported: true}
      }
      await sdk.clipboard.write({type: 'image', value: bytes})
      return {copied: true}
    }
  })

  try {
    tracker = startSelfStatsTracker(sdk)
  } catch {
    tracker = null
  }
}

export async function deactivate(): Promise<void> {
  if (slotVisibilityCleanup) {
    slotVisibilityCleanup()
    slotVisibilityCleanup = null
  }
  if (tracker) {
    await tracker.stop()
    tracker = null
  }
}
