import type {DownloadArtistRow, RawReport, RawStatRow, SeasonKey, SeasonProfileRow, SelfSnapshot} from './types.ts'

export type {SeasonKey}

export type RankItem = {
  id: string
  label: string
  plays: number
  durationMs: number
  share: number
  artworkUrl?: string
  artworkRef?: string
  compilation?: string[]
}

export type DayPoint = {
  id: string
  iso: string | null
  month: number
  day: number | null
  weekday: number | null
  plays: number
  durationMs: number
  playsKnown: boolean
}

export type MonthPoint = {
  month: number
  plays: number
  durationMs: number
}

export type Persona = {
  title: string
  subtitle: string
  tags: string[]
}

export type MonthlyArtistPoint = {
  month: number
  artist: RankItem | null
}

export type FavoriteArtist = {
  artist: RankItem
  months: number
  monthsList: number[]
}

export type SeasonTrackPoint = {
  season: SeasonKey
  track: RankItem | null
}

export type SeasonShare = {
  season: SeasonKey
  title: string
  mood: string
  durationMs: number
  percent: number
  artistCount: number
  trackCount: number
  topTrackShare: number
  topArtistShare: number
}

export type Report = {
  year: number
  hasData: boolean
  totalPlays: number
  totalDurationMs: number
  playsKnown: boolean
  activeDays: number
  totalDays: number
  longestStreak: number
  longestStreakStart: string | null
  averageDailyMs: number
  days: DayPoint[]
  months: MonthPoint[]
  topTracks: RankItem[]
  topArtists: RankItem[]
  topDay: DayPoint | null
  topMonth: MonthPoint | null
  monthlyArtists: MonthlyArtistPoint[]
  favoriteArtist: FavoriteArtist | null
  seasonTracks: Record<SeasonKey, RankItem | null>
  seasonShares: SeasonShare[]
  previousArtistIds: string[]
  unmatchedArtistMs: number
  unmatchedArtistShare: number
  selfSnapshot: SelfSnapshot | null
  downloadArtists: DownloadArtistRow[]
  persona: Persona
  warnings: string[]
}

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

export const SEASON_META: Record<SeasonKey, {title: string; word: string}> = {
  spring: {title: '春', word: '春天你喜欢'},
  summer: {title: '夏', word: '夏天你喜欢'},
  autumn: {title: '秋', word: '秋天你喜欢'},
  winter: {title: '冬', word: '冬天你喜欢'}
}

/**
 * 根据当季的听歌结构推导小字：曲库广度、单曲集中度、歌手集中度。
 * 宿主统计接口不提供流派/曲风字段，因此这里以可观测的“听歌口味类型”来动态生成。
 */
function deriveSeasonMood(
  profile: SeasonProfileRow | undefined,
  isDominant: boolean
): string {
  if (!profile || (profile.artistCount === 0 && profile.trackCount === 0)) return '随性漫游'
  if (profile.trackCount >= 45 || profile.artistCount >= 24) return '好奇心爆棚'
  if (profile.topTrackShare >= 0.22) return '单曲循环派'
  if (profile.topArtistShare >= 0.36) return '专一耳朵'
  if (profile.artistCount <= 5) return '小而美'
  if (isDominant) return '本季主旋律'
  if (profile.topArtistShare >= 0.2) return '长情陪伴'
  return '随性漫游'
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 分钟'
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))} 秒`
  const totalMinutes = Math.round(ms / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours <= 0) return `${minutes} 分钟`
  if (minutes === 0) return `${hours} 小时`
  return `${hours} 小时 ${minutes} 分钟`
}

export function formatDurationShort(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0h'
  const totalMinutes = Math.round(ms / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours >= 100) return `${Math.round(hours)}h`
  if (hours <= 0) return minutes > 0 ? `${minutes}m` : `${Math.max(1, Math.round(ms / 1000))}s`
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

export function formatPlays(plays: number): string {
  return new Intl.NumberFormat('zh-CN').format(Math.round(plays))
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365
}

function parseDay(
  row: RawStatRow,
  index: number,
  total: number
): {iso: string | null; month: number; day: number | null; weekday: number | null} {
  const text = `${row.label ?? ''} ${row.id}`
  let year: number | null = null
  let month: number | null = null
  let day: number | null = null

  const dashed = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  const compact = dashed ? null : text.match(/(?:^|\D)(\d{4})(\d{2})(\d{2})(?:\D|$)/)
  if (dashed) {
    year = Number(dashed[1])
    month = Number(dashed[2])
    day = Number(dashed[3])
  } else if (compact) {
    year = Number(compact[1])
    month = Number(compact[2])
    day = Number(compact[3])
  } else {
    const numeric = Number(row.id)
    if (Number.isFinite(numeric) && numeric > 1e11) {
      const date = new Date(numeric + SHANGHAI_OFFSET_MS)
      year = date.getUTCFullYear()
      month = date.getUTCMonth() + 1
      day = date.getUTCDate()
    }
  }

  if (year !== null && month !== null && day !== null && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    const date = new Date(Date.UTC(year, month - 1, day))
    const weekday = (date.getUTCDay() + 6) % 7
    return {
      iso: `${year}-${pad2(month)}-${pad2(day)}`,
      month,
      day,
      weekday
    }
  }

  return {
    iso: null,
    month: Math.min(12, Math.floor((index * 12) / Math.max(1, total)) + 1),
    day: null,
    weekday: null
  }
}

function shareOf(item: {plays: number; durationMs: number}, totalPlays: number, totalDurationMs: number, playsKnown: boolean): number {
  const share = playsKnown && totalPlays > 0
    ? item.plays / totalPlays
    : totalDurationMs > 0
      ? item.durationMs / totalDurationMs
      : 0
  return Math.max(0, Math.min(1, share))
}

function toRankItem(
  row: RawStatRow,
  totalPlays: number,
  totalDurationMs: number,
  playsKnown: boolean
): RankItem {
  const item = {
    id: row.id,
    label: (row.label ?? '').trim() || row.id,
    plays: row.plays ?? 0,
    durationMs: row.durationMs ?? 0
  }
  return {
    ...item,
    ...(row.artworkUrl ? {artworkUrl: row.artworkUrl} : {}),
    ...(row.artworkRef ? {artworkRef: row.artworkRef} : {}),
    ...(row.compilation?.length ? {compilation: row.compilation} : {}),
    share: shareOf(item, totalPlays, totalDurationMs, playsKnown)
  }
}

function toRankItems(
  rows: RawStatRow[],
  totalPlays: number,
  totalDurationMs: number,
  playsKnown: boolean
): RankItem[] {
  const items = rows
    .map(row => ({
      id: row.id,
      label: (row.label ?? '').trim(),
      plays: row.plays ?? 0,
      durationMs: row.durationMs ?? 0,
      playsKnown: row.plays !== null,
      artworkUrl: row.artworkUrl,
      artworkRef: row.artworkRef,
      compilation: row.compilation
    }))
    .filter(item =>
      item.label.length > 0 &&
      item.id !== 'artist:unknown' &&
      (item.plays > 0 || item.durationMs > 0)
    )

  items.sort((left, right) => {
    if (playsKnown) {
      const byPlays = right.plays - left.plays
      if (byPlays !== 0) return byPlays
    }
    return right.durationMs - left.durationMs
  })

  return items.slice(0, 20).map(item => ({
    id: item.id,
    label: item.label,
    plays: item.plays,
    durationMs: item.durationMs,
    ...(item.artworkUrl ? {artworkUrl: item.artworkUrl} : {}),
    ...(item.artworkRef ? {artworkRef: item.artworkRef} : {}),
    ...(item.compilation?.length ? {compilation: item.compilation} : {}),
    share: shareOf(item, totalPlays, totalDurationMs, playsKnown)
  }))
}

function buildPersona(
  activeDays: number,
  totalDays: number,
  topArtist: RankItem | undefined,
  artistCount: number,
  longestStreak: number,
  topTrack: RankItem | undefined,
  averageDailyMs: number
): Persona {
  const tags: string[] = []
  if (activeDays >= totalDays * 0.9) tags.push('全年无休')
  if (topArtist && topArtist.share >= 0.3) tags.push('专一耳朵')
  if (artistCount >= 60) tags.push('曲库探险家')
  if (longestStreak >= 30) tags.push('长情陪伴')
  if (topTrack && topTrack.plays >= 20) tags.push('单曲循环选手')
  if (averageDailyMs >= 30 * 60_000) tags.push('重度耳机党')
  if (tags.length === 0) tags.push('日常伴乐者')

  let title = '日常伴乐者'
  if (activeDays >= totalDays * 0.9) title = '全勤乐迷'
  else if (topArtist && topArtist.share >= 0.35) title = '专一型听众'
  else if (artistCount >= 60) title = '曲库探险家'
  else if (longestStreak >= 30) title = '长情陪伴者'
  else if (topTrack && topTrack.plays >= 20) title = '单曲循环选手'
  else if (averageDailyMs >= 30 * 60_000) title = '重度耳机党'

  let subtitle = '音乐是日常的背景音，也是偶尔的高光。'
  if (title === '全勤乐迷') subtitle = '几乎每一天，你都没有让耳朵闲着。'
  else if (title === '专一型听众') subtitle = '一旦喜欢上，就会反复听很久。'
  else if (title === '曲库探险家') subtitle = '你的耳朵总在寻找下一首没听过的歌。'
  else if (title === '长情陪伴者') subtitle = '那些歌陪你走过了一段不短的日子。'
  else if (title === '单曲循环选手') subtitle = '遇到对的那一首，你愿意听上百遍。'
  else if (title === '重度耳机党') subtitle = '耳机一戴，世界就安静了。'

  return {title, subtitle, tags: tags.slice(0, 3)}
}

function monthToSeason(month: number): SeasonKey {
  if (month === 12 || month === 1 || month === 2) return 'winter'
  if (month >= 3 && month <= 5) return 'spring'
  if (month >= 6 && month <= 8) return 'summer'
  return 'autumn'
}

function roundPercentages(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0)
  if (total <= 0) return values.map(() => 0)
  const exact = values.map(value => (value / total) * 100)
  const floors = exact.map(value => Math.floor(value))
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0)
  const order = exact
    .map((value, index) => ({index, fraction: value - Math.floor(value)}))
    .sort((left, right) => right.fraction - left.fraction)
  const result = [...floors]
  for (let index = 0;
 index < order.length && remainder > 0; index += 1) {
    result[order[index].index] += 1
    remainder -= 1
  }
  return result
}

export function deriveReport(raw: RawReport): Report {
  const totalDays = daysInYear(raw.year)
  const rawDays = raw.days ?? []

  const days: DayPoint[] = rawDays.map((row, index) => {
    const parsed = parseDay(row, index, rawDays.length)
    return {
      id: row.id,
      iso: parsed.iso,
      month: parsed.month,
      day: parsed.day,
      weekday: parsed.weekday,
      plays: row.plays ?? 0,
      durationMs: row.durationMs ?? 0,
      playsKnown: row.plays !== null
    }
  })

  let totalPlays = days.reduce((sum, day) => sum + day.plays, 0)
  let totalDurationMs = days.reduce((sum, day) => sum + day.durationMs, 0)
  let playsKnown = days.some(day => day.playsKnown)

  if (days.length === 0 && raw.summary.length > 0) {
    const row = raw.summary.find(item => item.id === 'total') ?? raw.summary[0]
    totalPlays = row.plays ?? 0
    totalDurationMs = row.durationMs ?? 0
    playsKnown = row.plays !== null
  }

  const activeDays = days.filter(day => day.plays > 0 || day.durationMs > 0).length
  const averageDailyMs = totalDurationMs / Math.max(1, totalDays)

  const sortedDays = [...days]
    .filter(day => day.iso !== null)
    .sort((left, right) => String(left.iso).localeCompare(String(right.iso)))
  let longestStreak = 0
  let longestStreakStart: string | null = null
  let currentStreak = 0
  let currentStart: string | null = null
  let previousTime: number | null = null
  for (const day of sortedDays) {
    const active = day.plays > 0 || day.durationMs > 0
    if (!active) {
      currentStreak = 0
      currentStart = null
      previousTime = null
      continue
    }
    const time = Date.parse(`${day.iso}T00:00:00Z`)
    const consecutive = previousTime !== null && time - previousTime === 86_400_000
    currentStreak = consecutive ? currentStreak + 1 : 1
    if (!consecutive) currentStart = day.iso
    if (currentStreak > longestStreak) {
      longestStreak = currentStreak
      longestStreakStart = currentStart
    }
    previousTime = time
  }

  const months: MonthPoint[] = Array.from({length: 12}, (_, index) => ({
    month: index + 1,
    plays: 0,
    durationMs: 0
  }))
  for (const day of days) {
    const bucket = months[day.month - 1]
    if (!bucket) continue
    bucket.plays += day.plays
    bucket.durationMs += day.durationMs
  }

  const topTracks = toRankItems(raw.tracks ?? [], totalPlays, totalDurationMs, playsKnown)
  const topArtists = toRankItems(raw.artists ?? [], totalPlays, totalDurationMs, playsKnown)

  const activeDayPoints = days.filter(day => day.plays > 0 || day.durationMs > 0)
  const topDay = activeDayPoints.length > 0
    ? activeDayPoints.reduce((best, day) => {
        if (playsKnown) return day.plays > best.plays ? day : best
        return day.durationMs > best.durationMs ? day : best
      })
    : null

  const activeMonths = months.filter(month => month.plays > 0 || month.durationMs > 0)
  const topMonth = activeMonths.length > 0
    ? activeMonths.reduce((best, month) => {
        if (playsKnown) return month.plays > best.plays ? month : best
        return month.durationMs > best.durationMs ? month : best
      })
    : null

  const monthlyArtists: MonthlyArtistPoint[] = (raw.monthlyArtists ?? [])
    .slice()
    .sort((left, right) => left.month - right.month)
    .map(point => ({
      month: point.month,
      artist: point.artist &&
        point.artist.id !== 'artist:unknown' &&
        (point.artist.label ?? '').trim().length > 0
        ? toRankItem(point.artist, totalPlays, totalDurationMs, playsKnown)
        : null
    }))

  let favoriteArtist: FavoriteArtist | null = null
  if (monthlyArtists.length > 0) {
    const counts = new Map<string, {artist: RankItem; monthsList: number[]; durationMs: number}>()
    for (const point of monthlyArtists) {
      if (!point.artist) continue
      if (point.artist.durationMs <= 0 && point.artist.plays <= 0) continue
      const key = point.artist.id || point.artist.label
      const existing = counts.get(key)
      if (existing) {
        existing.monthsList.push(point.month)
        existing.durationMs += point.artist.durationMs
      } else {
        counts.set(key, {
          artist: point.artist,
          monthsList: [point.month],
          durationMs: point.artist.durationMs
        })
      }
    }
    const candidates = [...counts.values()].sort(
      (left, right) => right.monthsList.length - left.monthsList.length || right.durationMs - left.durationMs
    )
    if (candidates.length > 0) {
      favoriteArtist = {
        artist: candidates[0].artist,
        months: candidates[0].monthsList.length,
        monthsList: candidates[0].monthsList
      }
    }
  }

  const seasonTracks: Record<SeasonKey, RankItem | null> = {
    spring: null,
    summer: null,
    autumn: null,
    winter: null
  }
  for (const entry of raw.seasonTracks ?? []) {
    seasonTracks[entry.season] = entry.track && (entry.track.label ?? '').trim().length > 0
      ? toRankItem(entry.track, totalPlays, totalDurationMs, playsKnown)
      : null
  }

  const seasonWeights: Record<SeasonKey, number> = {
    spring: 0,
    summer: 0,
    autumn: 0,
    winter: 0
  }
  for (const day of days) {
    seasonWeights[monthToSeason(day.month)] += day.durationMs
  }
  let weights: number[] = [seasonWeights.spring, seasonWeights.summer, seasonWeights.autumn, seasonWeights.winter]
  if (weights.every(value => value <= 0)) {
    const playWeights: Record<SeasonKey, number> = {spring: 0, summer: 0, autumn: 0, winter: 0}
    for (const day of days) playWeights[monthToSeason(day.month)] += day.plays
    weights = [playWeights.spring, playWeights.summer, playWeights.autumn, playWeights.winter]
  }
  const seasonPercents = roundPercentages(weights)
  const seasonKeys: SeasonKey[] = ['spring', 'summer', 'autumn', 'winter']
  const profileMap = new Map<SeasonKey, SeasonProfileRow>()
  for (const profile of raw.seasonProfiles ?? []) profileMap.set(profile.season, profile)
  const dominantPercent = Math.max(...seasonPercents)
  const seasonShares: SeasonShare[] = seasonKeys.map((season, index) => {
    const profile = profileMap.get(season)
    return {
      season,
      title: SEASON_META[season].title,
      mood: deriveSeasonMood(profile, seasonPercents[index] === dominantPercent && dominantPercent > 0),
      durationMs: weights[index],
      percent: seasonPercents[index],
      artistCount: profile?.artistCount ?? 0,
      trackCount: profile?.trackCount ?? 0,
      topTrackShare: profile?.topTrackShare ?? 0,
      topArtistShare: profile?.topArtistShare ?? 0
    }
  })

  const unmatchedArtistMs = raw.unmatchedArtist?.durationMs ?? 0
  const unmatchedArtistPlays = raw.unmatchedArtist?.plays ?? 0
  let unmatchedArtistShare = 0
  if (unmatchedArtistMs > 0 || unmatchedArtistPlays > 0) {
    if (totalDurationMs > 0 && unmatchedArtistMs > 0) {
      unmatchedArtistShare = unmatchedArtistMs / totalDurationMs
    } else if (totalPlays > 0) {
      unmatchedArtistShare = unmatchedArtistPlays / totalPlays
    }
    unmatchedArtistShare = Math.max(0, Math.min(1, unmatchedArtistShare))
  }

  const persona = buildPersona(
    activeDays,
    totalDays,
    topArtists[0],
    raw.artists?.length ?? 0,
    longestStreak,
    topTracks[0],
    averageDailyMs
  )

  return {
    year: raw.year,
    hasData: totalDurationMs > 0 || totalPlays > 0 || activeDays > 0,
    totalPlays,
    totalDurationMs,
    playsKnown,
    activeDays,
    totalDays,
    longestStreak,
    longestStreakStart,
    averageDailyMs,
    days,
    months,
    topTracks,
    topArtists,
    topDay,
    topMonth,
    monthlyArtists,
    favoriteArtist,
    seasonTracks,
    seasonShares,
    previousArtistIds: raw.previousArtistIds ?? [],
    unmatchedArtistMs,
    unmatchedArtistShare,
    selfSnapshot: raw.selfSnapshot ?? null,
    downloadArtists: raw.downloadArtists ?? [],
    persona,
    warnings: raw.warnings ?? []
  }
}
