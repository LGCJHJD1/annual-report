import {describe, expect, it} from 'vitest'
import {deriveReport, formatDuration, formatDurationShort} from '../src/report/derive.ts'
import type {RawReport} from '../src/report/types.ts'

function makeRaw(overrides: Partial<RawReport> = {}): RawReport {
  return {
    year: 2026,
    summary: [],
    days: [
      {id: '2026-01-01', plays: 10, durationMs: 30 * 60_000},
      {id: '2026-01-02', plays: 4, durationMs: 12 * 60_000},
      {id: '2026-01-03', plays: 0, durationMs: 0},
      {id: '2026-01-04', plays: 6, durationMs: 20 * 60_000},
      {id: '2026-07-04', plays: 30, durationMs: 120 * 60_000}
    ],
    tracks: [
      {id: 't1', label: '晴天', plays: 20, durationMs: 80 * 60_000},
      {id: 't2', label: '小星星', plays: 12, durationMs: 36 * 60_000},
      {id: 't3', label: '没听过', plays: 0, durationMs: 0}
    ],
    artists: [
      {id: 'a1', label: '周杰伦', plays: 30, durationMs: 120 * 60_000},
      {id: 'a2', label: '童声合唱团', plays: 12, durationMs: 36 * 60_000}
    ],
    warnings: [],
    ...overrides
  }
}

describe('deriveReport', () => {
  it('aggregates totals, active days and rankings', () => {
    const report = deriveReport(makeRaw())
    expect(report.hasData).toBe(true)
    expect(report.totalPlays).toBe(50)
    expect(report.totalDurationMs).toBe(182 * 60_000)
    expect(report.activeDays).toBe(4)
    expect(report.topTracks).toHaveLength(2)
    expect(report.topTracks[0]?.label).toBe('晴天')
    expect(report.topTracks[0]?.share).toBeCloseTo(0.4)
    expect(report.topArtists[0]?.label).toBe('周杰伦')
    expect(report.topDay?.id).toBe('2026-07-04')
    expect(report.topMonth?.month).toBe(7)
  })

  it('computes consecutive streak across only adjacent dates', () => {
    const report = deriveReport(makeRaw())
    expect(report.longestStreak).toBe(2)
    expect(report.longestStreakStart).toBe('2026-01-01')
  })

  it('falls back to duration when plays are unknown', () => {
    const report = deriveReport(makeRaw({
      days: [
        {id: '2026-03-01', plays: null, durationMs: 60 * 60_000},
        {id: '2026-03-02', plays: null, durationMs: 10 * 60_000}
      ],
      tracks: [
        {id: 't1', label: 'A', plays: null, durationMs: 40 * 60_000},
        {id: 't2', label: 'B', plays: null, durationMs: 70 * 60_000}
      ]
    }))
    expect(report.playsKnown).toBe(false)
    expect(report.totalDurationMs).toBe(70 * 60_000)
    expect(report.topTracks[0]?.label).toBe('B')
    expect(report.topDay?.id).toBe('2026-03-01')
  })

  it('returns an empty report when nothing was played', () => {
    const report = deriveReport(makeRaw({days: [], tracks: [], artists: []}))
    expect(report.hasData).toBe(false)
    expect(report.totalDurationMs).toBe(0)
    expect(report.persona.title).toBe('日常伴乐者')
  })

  it('derives monthly favorite artist, season tracks and season shares', () => {
    const report = deriveReport(makeRaw({
      monthlyArtists: [
        {month: 1, artist: {id: 'a1', label: '周杰伦', plays: 10, durationMs: 60_000}},
        {month: 2, artist: {id: 'a1', label: '周杰伦', plays: 8, durationMs: 55_000}},
        {month: 3, artist: {id: 'a2', label: '邓紫棋', plays: 5, durationMs: 40_000}}
      ],
      seasonTracks: [
        {season: 'spring', track: {id: 't1', label: '晴天', plays: 5, durationMs: 60_000}}
      ],
      previousArtistIds: ['a2', 'a1'],
      seasonProfiles: [
        {season: 'spring', trackCount: 62, artistCount: 28, topTrackShare: 0.08, topArtistShare: 0.12},
        {season: 'summer', trackCount: 18, artistCount: 9, topTrackShare: 0.32, topArtistShare: 0.25}
      ]
    }))
    expect(report.favoriteArtist?.artist.label).toBe('周杰伦')
    expect(report.favoriteArtist?.months).toBe(2)
    expect(report.seasonTracks.spring?.label).toBe('晴天')
    expect(report.seasonTracks.winter).toBeNull()
    expect(report.seasonShares).toHaveLength(4)
    expect(report.seasonShares.reduce((sum, item) => sum + item.percent, 0)).toBe(100)
    expect(report.previousArtistIds).toEqual(['a2', 'a1'])
    expect(report.seasonShares.find(item => item.season === 'spring')?.mood).toBe('好奇心爆棚')
    expect(report.seasonShares.find(item => item.season === 'summer')?.mood).toBe('单曲循环派')
  })

  it('ignores unknown artist placeholder rows and unlabeled rows', () => {
    const report = deriveReport(makeRaw({
      tracks: [
        {id: 'track:abc', label: '', plays: 5, durationMs: 10_000},
        {id: 'track:def', label: '晴天', plays: 3, durationMs: 9_000}
      ],
      artists: [
        {id: 'artist:unknown', plays: 99, durationMs: 999_000},
        {id: 'artist:xyz', label: '周杰伦', plays: 3, durationMs: 9_000}
      ],
      monthlyArtists: [
        {month: 1, artist: {id: 'artist:unknown', plays: 90, durationMs: 900_000}},
        {month: 2, artist: {id: 'artist:xyz', label: '周杰伦', plays: 3, durationMs: 9_000}}
      ],
      unmatchedArtist: {id: 'artist:unknown', plays: 15, durationMs: 30 * 60_000}
    }))
    expect(report.topTracks.map(item => item.label)).toEqual(['晴天'])
    expect(report.topArtists.map(item => item.label)).toEqual(['周杰伦'])
    expect(report.monthlyArtists[0]?.artist).toBeNull()
    expect(report.monthlyArtists[1]?.artist?.label).toBe('周杰伦')
    expect(report.favoriteArtist?.artist.label).toBe('周杰伦')
    expect(report.unmatchedArtistMs).toBe(30 * 60_000)
    expect(report.unmatchedArtistShare).toBeGreaterThan(0)
  })

  it('formats durations in Chinese units', () => {
    expect(formatDuration(0)).toBe('0 分钟')
    expect(formatDuration(45 * 60_000)).toBe('45 分钟')
    expect(formatDuration(125 * 60_000)).toBe('2 小时 5 分钟')
    expect(formatDurationShort(125 * 60_000)).toBe('2h 5m')
    expect(formatDurationShort(120 * 60_000)).toBe('2h')
  })
})
