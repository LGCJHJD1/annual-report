import type {
  MonthlyArtistRow,
  RawReport,
  RawStatRow,
  SeasonKey,
  SeasonProfileRow,
  SeasonTrackRow,
  SelfSnapshot
} from '../report/types.ts'
import {parseBilibiliSong, type ParsedSong} from './parse.ts'

export const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 86_400_000
export const SELF_STATS_PREFIX = 'selfstats:v1:'

export type TrackMeta = {
  key: string
  title: string
  sdkArtist: string
  song: string
  artist: string
  videoTitle?: string
  uploader?: string
  coverUrl?: string
  chapters?: {from: number; to: number; title: string}[]
  parsedBy?: string
  recognized: boolean
  durationMs?: number
}

export type BucketTrack = TrackMeta & {
  seconds: number
  plays: number
}

export type DayStat = {
  seconds: number
  plays: number
}

export type MonthBucket = {
  version: 1
  month: string
  days: Record<string, DayStat>
  tracks: Record<string, BucketTrack>
}

export type PendingEntry = {
  day: string
  trackKey: string
  meta: TrackMeta
  ms: number
  plays: number
}

export function emptyBucket(month: string): MonthBucket {
  return {version: 1, month, days: {}, tracks: {}}
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

export function shanghaiDay(atMs: number): string {
  const date = new Date(atMs + SHANGHAI_OFFSET_MS)
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

export function monthKeyOfDay(day: string): string {
  return `${SELF_STATS_PREFIX}${day.slice(0, 7)}`
}

export function monthNumber(day: string): number {
  return Number(day.slice(5, 7))
}

export function yearBounds(year: number): {startMs: number; endMs: number} {
  return {
    startMs: Date.UTC(year, 0, 1) - SHANGHAI_OFFSET_MS,
    endMs: Date.UTC(year + 1, 0, 1) - SHANGHAI_OFFSET_MS
  }
}

/** 把 [startMs, endMs) 按上海时区自然日拆成多段，跨午夜自动分开。 */
export function splitByShanghaiDay(startMs: number, endMs: number): {day: string; ms: number}[] {
  if (endMs <= startMs) return []
  const result: {day: string; ms: number}[] = []
  let cursor = startMs
  let guard = 0
  while (cursor < endMs && guard < 4) {
    const day = shanghaiDay(cursor)
    const nextMidnight = (Math.floor((cursor + SHANGHAI_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - SHANGHAI_OFFSET_MS
    const end = Math.min(endMs, nextMidnight)
    if (end > cursor) result.push({day, ms: end - cursor})
    cursor = end
    guard += 1
  }
  return result
}

export function isUsableArtistName(name: string | undefined): boolean {
  const trimmed = (name ?? '').trim()
  return trimmed.length > 0 && trimmed !== '未知歌手' && trimmed !== '歌手未知'
}

export function initialTrackMeta(key: string, title: string, sdkArtist: string, durationMs?: number): TrackMeta {
  const cleanTitle = title.trim()
  const cleanArtist = sdkArtist.trim()
  return {
    key,
    title: cleanTitle,
    sdkArtist: cleanArtist,
    song: cleanTitle,
    artist: isUsableArtistName(cleanArtist) ? cleanArtist : '',
    recognized: false,
    durationMs
  }
}

export function applyRecognition(
  meta: TrackMeta,
  parsed: ParsedSong,
  videoTitle: string,
  uploader: string,
  coverUrl?: string
): TrackMeta {
  const parsedArtist = parsed.artists.join(' / ')
  const sdkArtist = meta.sdkArtist.trim()
  const sdkValid = isUsableArtistName(sdkArtist) && (!uploader || sdkArtist !== uploader.trim())
  const artist = sdkValid ? sdkArtist : (parsedArtist || (isUsableArtistName(sdkArtist) ? sdkArtist : ''))
  return {
    ...meta,
    song: parsed.song || meta.title || meta.song,
    artist,
    videoTitle: videoTitle || meta.videoTitle,
    uploader: uploader || meta.uploader,
    coverUrl: coverUrl || meta.coverUrl,
    parsedBy: parsed.parsedBy ?? meta.parsedBy,
    recognized: Boolean(parsed.song || parsedArtist || videoTitle)
  }
}

export function mergeMeta(existing: TrackMeta, incoming: TrackMeta): TrackMeta {
  return {
    key: existing.key || incoming.key,
    title: incoming.title || existing.title,
    sdkArtist: incoming.sdkArtist || existing.sdkArtist,
    song: incoming.song || existing.song,
    artist: incoming.artist || existing.artist,
    videoTitle: incoming.videoTitle || existing.videoTitle,
    uploader: incoming.uploader || existing.uploader,
    coverUrl: incoming.coverUrl || existing.coverUrl,
    chapters: incoming.chapters?.length ? incoming.chapters : existing.chapters,
    parsedBy: incoming.parsedBy || existing.parsedBy,
    recognized: existing.recognized || incoming.recognized,
    durationMs: incoming.durationMs ?? existing.durationMs
  }
}

export function applyPendingToBucket(bucket: MonthBucket, entries: PendingEntry[]): void {
  for (const entry of entries) {
    const ms = Math.max(0, entry.ms)
    const plays = Math.max(0, entry.plays)
    if (ms > 0 || plays > 0) {
      const day = bucket.days[entry.day] ?? {seconds: 0, plays: 0}
      day.seconds += ms / 1000
      day.plays += plays
      bucket.days[entry.day] = day
    }
    const existing = bucket.tracks[entry.trackKey]
    const meta = existing ? mergeMeta(existing, entry.meta) : {...entry.meta}
    const seconds = (existing?.seconds ?? 0) + ms / 1000
    const totalPlays = (existing?.plays ?? 0) + plays
    if (ms > 0 || plays > 0 || entry.meta.recognized || existing) {
      bucket.tracks[entry.trackKey] = {...meta, seconds, plays: totalPlays}
    }
  }
}

type AggregatedTrack = {
  meta: TrackMeta
  seconds: number
  plays: number
}

type AggregatedTotals = {
  seconds: number
  plays: number
}

function trackLabel(meta: TrackMeta): string {
  return (meta.song || meta.title || meta.videoTitle || '').trim()
}

function resolvedArtist(meta: TrackMeta): string {
  const name = (meta.artist || '').trim()
  if (!isUsableArtistName(name)) return ''
  if (meta.uploader && name === meta.uploader.trim()) return ''
  return name
}

function normalizeMetaForOutput(meta: TrackMeta): TrackMeta {
  const currentArtist = resolvedArtist(meta)
  if (meta.recognized && currentArtist) return meta
  const parsed = parseBilibiliSong({title: meta.title || meta.song || '', desc: '', uploader: '', tags: []})
  if (!parsed.song && parsed.artists.length === 0) return meta
  return {
    ...meta,
    song: parsed.song || meta.song,
    artist: currentArtist || parsed.artists.join(' / '),
    recognized: true
  }
}

function aggregateBuckets(buckets: MonthBucket[]): Map<string, AggregatedTrack> {
  const tracks = new Map<string, AggregatedTrack>()
  for (const bucket of buckets) {
    for (const [key, entry] of Object.entries(bucket.tracks)) {
      if ((entry.seconds ?? 0) <= 0 && (entry.plays ?? 0) <= 0) continue
      const existing = tracks.get(key)
      if (existing) {
        existing.meta = normalizeMetaForOutput(mergeMeta(existing.meta, entry))
        existing.seconds += entry.seconds
        existing.plays += entry.plays
      } else {
        tracks.set(key, {meta: normalizeMetaForOutput({...entry}), seconds: entry.seconds, plays: entry.plays})
      }
    }
  }
  return tracks
}

function toTrackRow(key: string, track: AggregatedTrack): RawStatRow | null {
  const label = trackLabel(track.meta)
  if (!label) return null
  return {
    id: `self:track:${key}`,
    label,
    plays: Math.round(track.plays),
    durationMs: Math.round(track.seconds * 1000),
    ...(track.meta.coverUrl ? {artworkUrl: track.meta.coverUrl} : {})
  }
}

function aggregateArtists(tracks: Map<string, AggregatedTrack>): {
  rows: RawStatRow[]
  unmatched: {seconds: number; plays: number} | null
} {
  const artists = new Map<string, AggregatedTotals>()
  let unknownSeconds = 0
  let unknownPlays = 0
  for (const track of tracks.values()) {
    const name = resolvedArtist(track.meta)
    if (!name) {
      unknownSeconds += track.seconds
      unknownPlays += track.plays
      continue
    }
    const totals = artists.get(name) ?? {seconds: 0, plays: 0}
    totals.seconds += track.seconds
    totals.plays += track.plays
    artists.set(name, totals)
  }
  const rows: RawStatRow[] = [...artists.entries()]
    .map(([name, totals]) => ({
      id: `self:artist:${name}`,
      label: name,
      plays: Math.round(totals.plays),
      durationMs: Math.round(totals.seconds * 1000)
    }))
    .sort((left, right) => right.durationMs - left.durationMs)
  const unmatched = unknownSeconds > 0 || unknownPlays > 0
    ? {seconds: unknownSeconds, plays: unknownPlays}
    : null
  return {rows, unmatched}
}

function seasonMonths(season: SeasonKey): number[] {
  if (season === 'spring') return [3, 4, 5]
  if (season === 'summer') return [6, 7, 8]
  if (season === 'autumn') return [9, 10, 11]
  return [12, 1, 2]
}

function seasonRangeBuckets(buckets: MonthBucket[], season: SeasonKey): MonthBucket[] {
  const months = new Set(seasonMonths(season))
  return buckets.filter(bucket => months.has(Number(bucket.month.slice(-2))))
}

export function buildSelfSnapshot(buckets: MonthBucket[]): SelfSnapshot | null {
  const allTracks = aggregateBuckets(buckets)
  const activeDaySet = new Set<string>()
  let totalSeconds = 0
  let totalPlays = 0
  for (const bucket of buckets) {
    for (const [day, stat] of Object.entries(bucket.days)) {
      if (stat.seconds <= 0 && stat.plays <= 0) continue
      activeDaySet.add(day)
      totalSeconds += stat.seconds
      totalPlays += stat.plays
    }
  }
  if (activeDaySet.size === 0 && allTracks.size === 0) return null
  const sortedDays = [...activeDaySet].sort()
  const topTracks = [...allTracks.values()]
    .filter(track => track.seconds > 0 || track.plays > 0)
    .map(track => ({
      label: trackLabel(track.meta) || '未知曲目',
      ...(resolvedArtist(track.meta) ? {artist: resolvedArtist(track.meta)} : {}),
      plays: Math.round(track.plays),
      durationMs: Math.round(track.seconds * 1000),
      ...(track.meta.coverUrl ? {artworkUrl: track.meta.coverUrl} : {})
    }))
    .sort((left, right) => right.plays - left.plays || right.durationMs - left.durationMs)
    .slice(0, 10)
  const {rows: artistRows} = aggregateArtists(allTracks)
  const topArtists = artistRows.slice(0, 10).map(row => ({
    label: (row.label ?? '').trim() || '未知歌手',
    plays: row.plays ?? 0,
    durationMs: row.durationMs
  }))
  return {
    startDay: sortedDays[0] ?? '',
    endDay: sortedDays[sortedDays.length - 1] ?? sortedDays[0] ?? '',
    activeDays: activeDaySet.size,
    totalDurationMs: Math.round(totalSeconds * 1000),
    totalPlays: Math.round(totalPlays),
    topTracks,
    topArtists
  }
}

export function buildMetaLookup(buckets: MonthBucket[]): Map<string, {song: string; artist: string; coverUrl?: string; chapters?: {from: number; to: number; title: string}[]}> {
  const map = new Map<string, {song: string; artist: string; coverUrl?: string; chapters?: {from: number; to: number; title: string}[]}>()
  for (const bucket of buckets) {
    for (const entry of Object.values(bucket.tracks)) {
      const normalized = normalizeMetaForOutput(entry)
      const song = (normalized.song || normalized.title || normalized.videoTitle || '').trim()
      const artist = resolvedArtist(normalized)
      const coverUrl = entry.coverUrl
      if (!song && !artist && !coverUrl) continue
      const keys = [entry.title, entry.song, entry.videoTitle]
        .map(value => (value ?? '').trim().toLowerCase())
        .filter(Boolean)
      for (const key of keys) {
        const existing = map.get(key) ?? {song: '', artist: ''}
        map.set(key, {
          song: song || existing.song,
          artist: artist || existing.artist,
          ...(coverUrl || existing.coverUrl ? {coverUrl: coverUrl || existing.coverUrl} : {}),
          ...(normalized.chapters?.length || existing.chapters?.length ? {chapters: normalized.chapters?.length ? normalized.chapters : existing.chapters} : {})
        })
      }
    }
  }
  return map
}

export function buildRawReportFromBuckets(
  year: number,
  buckets: MonthBucket[],
  previousArtistIds: string[]
): RawReport | null {
  const hasData = buckets.some(bucket =>
    Object.values(bucket.days).some(day => day.seconds > 0 || day.plays > 0) ||
    Object.values(bucket.tracks).some(track => track.seconds > 0 || track.plays > 0)
  )
  if (!hasData) return null

  const dayMap = new Map<string, AggregatedTotals>()
  for (const bucket of buckets) {
    for (const [day, stat] of Object.entries(bucket.days)) {
      if (stat.seconds <= 0 && stat.plays <= 0) continue
      const existing = dayMap.get(day) ?? {seconds: 0, plays: 0}
      existing.seconds += stat.seconds
      existing.plays += stat.plays
      dayMap.set(day, existing)
    }
  }
  const sortedDays = [...dayMap.entries()].sort(([left], [right]) => left.localeCompare(right))
  const days: RawStatRow[] = sortedDays.map(([day, totals]) => ({
    id: day,
    plays: Math.round(totals.plays),
    durationMs: Math.round(totals.seconds * 1000)
  }))

  const allTracks = aggregateBuckets(buckets)
  const tracks = [...allTracks.entries()]
    .map(([key, track]) => toTrackRow(key, track))
    .filter((row): row is RawStatRow => row !== null)
  const {rows: artists, unmatched} = aggregateArtists(allTracks)
  const unmatchedArtist: RawStatRow | null = unmatched
    ? {
        id: 'artist:unknown',
        plays: Math.round(unmatched.plays),
        durationMs: Math.round(unmatched.seconds * 1000)
      }
    : null

  const monthlyArtists: MonthlyArtistRow[] = []
  for (let month = 1; month <= 12; month += 1) {
    const monthBuckets = buckets.filter(bucket => Number(bucket.month.slice(-2)) === month)
    const monthTracks = aggregateBuckets(monthBuckets)
    const {rows: monthArtists} = aggregateArtists(monthTracks)
    const top = monthArtists.slice().sort((left, right) =>
      right.durationMs - left.durationMs || (right.plays ?? 0) - (left.plays ?? 0)
    )[0]
    monthlyArtists.push({
      month,
      artist: top
        ? {id: top.id, label: top.label, plays: top.plays, durationMs: top.durationMs}
        : null
    })
  }

  const seasons: SeasonKey[] = ['spring', 'summer', 'autumn', 'winter']
  const seasonTracks: SeasonTrackRow[] = []
  const seasonProfiles: SeasonProfileRow[] = []
  for (const season of seasons) {
    const seasonBuckets = seasonRangeBuckets(buckets, season)
    const seasonTracksMap = aggregateBuckets(seasonBuckets)
    const trackRows = [...seasonTracksMap.entries()]
      .map(([key, track]) => toTrackRow(key, track))
      .filter((row): row is RawStatRow => row !== null)
      .sort((left, right) => (right.plays ?? 0) - (left.plays ?? 0) || right.durationMs - left.durationMs)
    const topTrack = trackRows[0] ?? null
    const totalTrackMs = trackRows.reduce((sum, row) => sum + row.durationMs, 0)
    const {rows: seasonArtistRows} = aggregateArtists(seasonTracksMap)
    const topArtist = seasonArtistRows[0] ?? null
    const totalArtistMs = seasonArtistRows.reduce((sum, row) => sum + row.durationMs, 0)
    seasonTracks.push({season, track: topTrack})
    seasonProfiles.push({
      season,
      trackCount: trackRows.length,
      artistCount: seasonArtistRows.length,
      topTrackShare: topTrack && totalTrackMs > 0 ? topTrack.durationMs / totalTrackMs : 0,
      topArtistShare: topArtist && totalArtistMs > 0 ? topArtist.durationMs / totalArtistMs : 0
    })
  }

  const earliestDay = sortedDays[0]?.[0] ?? `${year}-01-01`
  const yearStart = `${year}-01-01`
  const warnings = [
    earliestDay > yearStart
      ? `本年使用插件自建播放统计（自 ${earliestDay} 开始记录，此前本年数据未纳入）`
      : `本年使用插件自建播放统计（自 ${earliestDay} 起）`
  ]

  return {
    year,
    summary: [],
    days,
    tracks,
    artists,
    monthlyArtists,
    seasonTracks,
    seasonProfiles,
    previousArtistIds,
    unmatchedArtist,
    coverage: {
      timezone: 'Asia/Shanghai',
      precision: 'day',
      startMs: yearBounds(year).startMs,
      endMs: yearBounds(year).endMs
    },
    warnings
  }
}
