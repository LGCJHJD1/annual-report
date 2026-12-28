/** 统计行，与 SDK 的 StatisticsRow 结构一致。 */
export type RawStatRow = {
  id: string
  label?: string
  plays: number | null
  durationMs: number
  /** 曲目/当季单曲可携带 B 站视频封面（https） */
  artworkUrl?: string
  /** 宿主页面授权后的封面引用（view.resolveArtwork 使用） */
  artworkRef?: string
  /** 合集视频的章节歌名列表 */
  compilation?: string[]
}

export type SnapshotTrack = {
  label: string
  artist?: string
  plays: number
  durationMs: number
  artworkUrl?: string
  artworkRef?: string
}

export type DownloadArtistRow = {
  label: string
  songs: number
  durationMs: number
}

export type SnapshotArtist = {
  label: string
  plays: number
  durationMs: number
}

/** 本机自建记录的独立快照（不参与年度宿主统计，避免重复计数） */
export type SelfSnapshot = {
  startDay: string
  endDay: string
  activeDays: number
  totalDurationMs: number
  totalPlays: number
  topTracks: SnapshotTrack[]
  topArtists: SnapshotArtist[]
}

export type RawCoverage = {
  timezone: 'Asia/Shanghai'
  precision: 'day'
  startMs: number
  endMs: number
}

export type MonthlyArtistRow = {
  month: number
  artist: RawStatRow | null
}

export type SeasonKey = 'spring' | 'summer' | 'autumn' | 'winter'

export type SeasonTrackRow = {
  season: SeasonKey
  track: RawStatRow | null
}

export type SeasonProfileRow = {
  season: SeasonKey
  trackCount: number
  artistCount: number
  topTrackShare: number
  topArtistShare: number
}

/** 后端返回给页面的原始年度数据。 */
export type RawReport = {
  year: number
  summary: RawStatRow[]
  days: RawStatRow[]
  tracks: RawStatRow[]
  artists: RawStatRow[]
  monthlyArtists?: MonthlyArtistRow[]
  seasonTracks?: SeasonTrackRow[]
  seasonProfiles?: SeasonProfileRow[]
  previousArtistIds?: string[]
  /** artist:unknown 占位行：歌手未匹配成功，不代表歌曲没有歌手。 */
  unmatchedArtist?: RawStatRow | null
  /** 本机启用以来的自建统计快照，独立展示 */
  selfSnapshot?: SelfSnapshot | null
  /** 下载库中按歌手汇总的已下载歌曲数 */
  downloadArtists?: DownloadArtistRow[]
  coverage?: RawCoverage
  warnings: string[]
}
