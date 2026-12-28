import type {Sdk, StatisticsDimension, StatisticsRow} from '@bilimusic/plugin-sdk'
import type {
  MonthlyArtistRow,
  RawCoverage,
  RawReport,
  RawStatRow,
  SeasonKey,
  SeasonProfileRow,
  SeasonTrackRow
} from './types.ts'

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000
const MAX_PAGES = 40
const MAX_MONTH_ARTIST_PAGES = 8
const MAX_SEASON_TRACK_PAGES = 8
const MAX_SEASON_ARTIST_PAGES = 8
const MAX_PREV_ARTIST_PAGES = 8

export function currentYear(): number {
  return new Date(Date.now() + SHANGHAI_OFFSET_MS).getUTCFullYear()
}

/** 按账户日历 Asia/Shanghai 计算整年半开区间。 */
export function yearBounds(year: number): {startMs: number; endMs: number} {
  return {
    startMs: Date.UTC(year, 0, 1) - SHANGHAI_OFFSET_MS,
    endMs: Date.UTC(year + 1, 0, 1) - SHANGHAI_OFFSET_MS
  }
}

function monthBounds(year: number, monthIndex: number): {startMs: number; endMs: number} {
  return {
    startMs: Date.UTC(year, monthIndex, 1) - SHANGHAI_OFFSET_MS,
    endMs: Date.UTC(year, monthIndex + 1, 1) - SHANGHAI_OFFSET_MS
  }
}

function toRow(row: StatisticsRow): RawStatRow {
  return {
    id: row.id,
    label: row.label,
    plays: row.plays,
    durationMs: row.durationMs
  }
}

async function queryAll(
  sdk: Sdk,
  dimension: StatisticsDimension,
  startMs: number,
  endMs: number,
  maxPages = MAX_PAGES
): Promise<{rows: RawStatRow[]; coverage?: RawCoverage; truncated: boolean}> {
  const rows: RawStatRow[] = []
  let cursor: string | undefined
  let coverage: RawCoverage | undefined
  let truncated = false

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const page = await sdk.statistics.query({startMs, endMs, dimension, cursor})
    for (const item of page.items) rows.push(toRow(item))
    coverage = page.coverage as RawCoverage
    if (!page.next) return {rows, coverage, truncated}
    cursor = page.next
  }
  truncated = true
  return {rows, coverage, truncated}
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function codeOf(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as {code: unknown}).code)
  }
  return ''
}

function isUsableTrack(row: RawStatRow): boolean {
  return (row.label ?? '').trim().length > 0
}

function isUsableArtist(row: RawStatRow): boolean {
  return row.id !== 'artist:unknown' && (row.label ?? '').trim().length > 0
}

function hasAnyPlays(rows: RawStatRow[]): boolean {
  return rows.some(row => row.plays !== null && row.plays > 0)
}

/** 按播放次数排序（若旧记录没有次数则按时长）。 */
function sortRowsAuto(rows: RawStatRow[]): RawStatRow[] {
  const playsPrimary = hasAnyPlays(rows)
  return [...rows]
    .filter(row => (row.plays ?? 0) > 0 || row.durationMs > 0)
    .sort((left, right) => {
      if (playsPrimary) {
        const byPlays = (right.plays ?? 0) - (left.plays ?? 0)
        if (byPlays !== 0) return byPlays
      }
      return right.durationMs - left.durationMs
    })
}

/** 月度歌手按参考报告的“听歌时长”口径排序。 */
function sortRowsByDuration(rows: RawStatRow[]): RawStatRow[] {
  return [...rows]
    .filter(row => row.durationMs > 0 || (row.plays ?? 0) > 0)
    .sort((left, right) => right.durationMs - left.durationMs || (right.plays ?? 0) - (left.plays ?? 0))
}

async function loadMonthlyArtists(sdk: Sdk, year: number): Promise<MonthlyArtistRow[]> {
  const tasks = Array.from({length: 12}, async (_, monthIndex) => {
    try {
      const bounds = monthBounds(year, monthIndex)
      const result = await queryAll(sdk, 'artist', bounds.startMs, bounds.endMs, MAX_MONTH_ARTIST_PAGES)
      const top = sortRowsByDuration(result.rows.filter(isUsableArtist))[0] ?? null
      return {month: monthIndex + 1, artist: top} satisfies MonthlyArtistRow
    } catch {
      return {month: monthIndex + 1, artist: null} satisfies MonthlyArtistRow
    }
  })
  return Promise.all(tasks)
}

function concentrationShare(rows: RawStatRow[], top: RawStatRow | null): number {
  if (!top) return 0
  const totalDuration = rows.reduce((sum, row) => sum + row.durationMs, 0)
  if (totalDuration > 0) {
    return Math.max(0, Math.min(1, top.durationMs / totalDuration))
  }
  const totalPlays = rows.reduce((sum, row) => sum + (row.plays ?? 0), 0)
  if (totalPlays > 0) {
    return Math.max(0, Math.min(1, (top.plays ?? 0) / totalPlays))
  }
  return 0
}

function combineRows(rows: RawStatRow[]): RawStatRow[] {
  const merged = new Map<string, {id: string; label?: string; plays: number | null; durationMs: number}>()
  for (const row of rows) {
    const existing = merged.get(row.id)
    if (!existing) {
      merged.set(row.id, {
        id: row.id,
        label: row.label,
        plays: row.plays,
        durationMs: row.durationMs
      })
      continue
    }
    existing.label = existing.label || row.label
    existing.durationMs += row.durationMs
    existing.plays = existing.plays === null || row.plays === null ? null : existing.plays + row.plays
  }
  return [...merged.values()]
}

async function loadSeasonData(
  sdk: Sdk,
  year: number
): Promise<{seasonTracks: SeasonTrackRow[]; seasonProfiles: SeasonProfileRow[]}> {
  const seasons: {season: SeasonKey; ranges: {startMonth: number; endMonth: number; endYearOffset: number}[]}[] = [
    {season: 'spring', ranges: [{startMonth: 2, endMonth: 5, endYearOffset: 0}]},
    {season: 'summer', ranges: [{startMonth: 5, endMonth: 8, endYearOffset: 0}]},
    {season: 'autumn', ranges: [{startMonth: 8, endMonth: 11, endYearOffset: 0}]},
    {
      season: 'winter',
      ranges: [
        {startMonth: 0, endMonth: 2, endYearOffset: 0},
        {startMonth: 11, endMonth: 0, endYearOffset: 1}
      ]
    }
  ]
  const tasks = seasons.map(async definition => {
    try {
      const trackRowsRaw: RawStatRow[] = []
      const artistRowsRaw: RawStatRow[] = []
      for (const range of definition.ranges) {
        const startMs = Date.UTC(year, range.startMonth, 1) - SHANGHAI_OFFSET_MS
        const endMs = Date.UTC(year + range.endYearOffset, range.endMonth, 1) - SHANGHAI_OFFSET_MS
        const [trackResult, artistResult] = await Promise.all([
          queryAll(sdk, 'track', startMs, endMs, MAX_SEASON_TRACK_PAGES),
          queryAll(sdk, 'artist', startMs, endMs, MAX_SEASON_ARTIST_PAGES)
        ])
        trackRowsRaw.push(...trackResult.rows)
        artistRowsRaw.push(...artistResult.rows)
      }
      const labeledTracks = combineRows(trackRowsRaw).filter(isUsableTrack)
      const labeledArtists = combineRows(artistRowsRaw).filter(isUsableArtist)
      const trackRows = sortRowsAuto(labeledTracks)
      const artistRows = sortRowsAuto(labeledArtists)
      const topTrack = trackRows[0] ?? null
      const topArtist = artistRows[0] ?? null
      return {
        track: {season: definition.season, track: topTrack} satisfies SeasonTrackRow,
        profile: {
          season: definition.season,
          trackCount: trackRows.length,
          artistCount: artistRows.length,
          topTrackShare: concentrationShare(labeledTracks, topTrack),
          topArtistShare: concentrationShare(labeledArtists, topArtist)
        } satisfies SeasonProfileRow
      }
    } catch {
      return {
        track: {season: definition.season, track: null} satisfies SeasonTrackRow,
        profile: {
          season: definition.season,
          trackCount: 0,
          artistCount: 0,
          topTrackShare: 0,
          topArtistShare: 0
        } satisfies SeasonProfileRow
      }
    }
  })
  const results = await Promise.all(tasks)
  return {
    seasonTracks: results.map(result => result.track),
    seasonProfiles: results.map(result => result.profile)
  }
}

export async function loadPreviousArtistRows(sdk: Sdk, year: number): Promise<RawStatRow[]> {
  try {
    const bounds = yearBounds(year - 1)
    const result = await queryAll(sdk, 'artist', bounds.startMs, bounds.endMs, MAX_PREV_ARTIST_PAGES)
    return sortRowsAuto(result.rows.filter(isUsableArtist)).slice(0, 10)
  } catch {
    return []
  }
}

export async function loadPreviousArtistIds(sdk: Sdk, year: number): Promise<string[]> {
  return (await loadPreviousArtistRows(sdk, year)).map(row => row.id)
}

export async function loadYearReport(sdk: Sdk, year: number): Promise<RawReport> {
  const {startMs, endMs} = yearBounds(year)
  const warnings: string[] = []

  const days = await queryAll(sdk, 'day', startMs, endMs)
  if (days.truncated) warnings.push('逐日数据过多，仅取前部分记录')

  let summaryRows: RawStatRow[] = []
  try {
    const result = await queryAll(sdk, 'summary', startMs, endMs)
    summaryRows = result.rows
  } catch (error) {
    warnings.push(`年度汇总读取失败：${messageOf(error)}`)
  }

  let tracks: RawStatRow[] = []
  try {
    const result = await queryAll(sdk, 'track', startMs, endMs)
    tracks = result.rows.filter(isUsableTrack)
    if (result.truncated) warnings.push('曲目排行过长，仅取前部分记录')
  } catch (error) {
    if (codeOf(error) === 'unsupported') {
      warnings.push('部分月份缺少逐日明细，暂无法给出年度曲目排行')
    } else {
      warnings.push(`曲目排行读取失败：${messageOf(error)}`)
    }
  }

  let artists: RawStatRow[] = []
  let unmatchedArtist: RawStatRow | null = null
  try {
    const result = await queryAll(sdk, 'artist', startMs, endMs)
    unmatchedArtist = result.rows.find(row =>
      row.id === 'artist:unknown' && (row.durationMs > 0 || (row.plays ?? 0) > 0)
    ) ?? null
    artists = result.rows.filter(isUsableArtist)
    if (result.truncated) warnings.push('歌手排行过长，仅取前部分记录')
  } catch (error) {
    if (codeOf(error) === 'unsupported') {
      warnings.push('部分月份缺少逐日明细，暂无法给出年度歌手排行')
    } else {
      warnings.push(`歌手排行读取失败：${messageOf(error)}`)
    }
  }

  const [monthlyArtists, seasonData, previousArtistIds] = await Promise.all([
    loadMonthlyArtists(sdk, year),
    loadSeasonData(sdk, year),
    loadPreviousArtistIds(sdk, year)
  ])

  return {
    year,
    summary: summaryRows,
    days: days.rows,
    tracks,
    artists,
    monthlyArtists,
    seasonTracks: seasonData.seasonTracks,
    seasonProfiles: seasonData.seasonProfiles,
    previousArtistIds,
    unmatchedArtist,
    coverage: days.coverage,
    warnings
  }
}
