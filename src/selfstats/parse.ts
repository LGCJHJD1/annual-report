export type BiliMetadata = {
  title: string
  desc: string
  uploader: string
  tags: string[]
}

export type ParsedSong = {
  song: string | null
  songAlias: string | null
  artists: string[]
  parsedBy:
    | 'title'
    | 'desc'
    | 'desc-fields'
    | 'desc-labeled'
    | 'desc-credits'
    | 'desc-tags-dash'
    | 'title-dash'
    | 'title-dash-tight'
    | 'title-tags-dash'
    | 'title-slash'
    | 'title-bracket'
    | null
}

function unique(values: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const key = value.toLowerCase()
    if (!value || seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}

function stripTrailingGroup(value: string): string {
  return value.replace(/\s*[（(][^）)]*[）)]\s*$/u, '').trim()
}

function splitArtists(raw: string): string[] {
  const cleaned = stripTrailingGroup(raw.trim())
    .replace(/^[【\[（(]\s*/, '')
    .replace(/\s*[】\]]\s*$/, '')
    .trim()
  if (!cleaned) return []
  return unique(
    cleaned
      .split(/\s*[\/／|｜丨、,，&＆·•・]\s*|\s+(?:feat\.?|ft\.?)\s+/i)
      .map(item => stripTrailingGroup(item.trim()))
      .filter(Boolean)
      .slice(0, 8)
  )
}

const GENERIC_BRACKET = /(?:动态歌词|歌词排版|原创|翻唱|纯音乐|MV|PV|BGA|MAD|AMV|手书|混剪|音乐|歌曲|听歌|高音质|推荐|日推|分享|招募|激励计划|初投稿|术力口|VOCALOID|Synthesizer|音频可视化|4K|60帧|演出还原|音游)/i

function stripBracketTags(value: string): string {
  let text = value.trim()
  let previous = ''
  while (text !== previous) {
    previous = text
    text = text.replace(/^[【\[][^】\]]*[】\]]\s*/u, '').trim()
  }
  previous = ''
  while (text !== previous) {
    previous = text
    text = text.replace(/\s*[【\[][^】\]]*[】\]]$/u, '').trim()
  }
  return text
}

function usefulTagsIn(text: string, tags: string[]): string[] {
  const haystack = text.toLowerCase()
  const matched: {tag: string; index: number}[] = []
  for (const rawTag of tags) {
    const tag = rawTag.trim()
    if (tag.length < 2 || GENERIC_BRACKET.test(tag)) continue
    const index = haystack.indexOf(tag.toLowerCase())
    if (index >= 0) matched.push({tag, index})
  }
  matched.sort((left, right) => left.index - right.index)
  return unique(matched.map(item => item.tag))
}
const DESCRIPTOR_SEGMENT = /^(?:\s*(?:日语|中文|英语|粤语|国语|原创|初原创|原创曲|初投稿|翻唱|纯音乐|动态歌词|歌词排版|动态歌词排版|MV|PV|BGA|MAD|AMV|手书|混剪|音乐|歌曲|听歌|高音质|术力口|VOCALOID|UTAU|虚拟歌手|中文原创|日语原创|原创音乐)[\s·、/]*)+$/i

function bracketArtist(candidate: string, tags: string[]): string[] {
  const text = candidate.trim()
  if (!text || GENERIC_BRACKET.test(text)) return []
  const lower = text.toLowerCase()
  const confirmed = tags.some(tag => {
    const value = tag.trim().toLowerCase()
    if (value.length < 2) return false
    return value === lower || lower.includes(value) || value.includes(lower)
  })
  return confirmed ? splitArtists(text) : []
}

function creditArtists(desc: string, source: string): string[] {
  const pattern = new RegExp(`^\\s*(?:${source})\\s*[:：]\\s*(.+)$`, 'gim')
  const names: string[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(desc)) !== null) {
    names.push(...splitArtists(match[1]))
  }
  return unique(names)
}

function cleanerTitleSegment(raw: string): string {
  const cut = raw.search(/\s+但\s+(?=.*(?:\d+\s*FPS|4K|60帧|120帧|帧率|颜色|调色|补帧))/iu)
  return (cut > 0 ? raw.slice(0, cut) : raw)
    .replace(/\s*#[0-9A-Fa-f]{6}\s*$/u, '')
    .trim()
}

function coverFromTitle(title: string): string[] {
  const named = title.match(/(?:翻唱|Covered\s+by|Cover(?:\s+|\.)?by)\s*[:：]\s*([^\n）)\]】]+)/iu)
  if (named) return splitArtists(named[1])
  const by = title.match(/(?:翻唱|Cover)\s+by\s+([^\n）)\]】]+)/iu)
  return by ? splitArtists(by[1]) : []
}

function cleanFieldsSong(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  // 去掉 TITLE 行里附带的括号说明，例如 (Long ver.)
  return stripTrailingGroup(trimmed)
}

/**
 * 从 B 站视频元数据解析歌曲名与歌手。
 * 规则 1：标题里的《歌名》，书名号前视为歌手；
 * 规则 2：简介里的“歌曲：歌名 - 歌手”（兼容 歌名/曲名）；
 * 规则 3：简介里的 TITLE / ARTIST 字段（BMS / BOF 等活动投稿常见）；
 * 规则 4：去掉【栏目标签】后按“歌手 - 歌名”解析。
 * 解析不出时返回空结果，由调用方标记待识别，不猜测。
 */
export function parseBilibiliSong(meta: BiliMetadata): ParsedSong {
  const title = meta.title ?? ''

  const titleSong = title.match(/《([^《》]+)》/)
  if (titleSong) {
    const song = titleSong[1].trim()
    const prefix = title.slice(0, titleSong.index ?? 0)
    const quotedWorks = new Set<string>()
    const quotePattern = /《([^《》]+)》/gu
    let quoted: RegExpExecArray | null
    let quoteIndex = 0
    while ((quoted = quotePattern.exec(title)) !== null) {
      if (quoteIndex > 0) quotedWorks.add(quoted[1].trim().toLowerCase())
      quoteIndex += 1
    }
    let rawArtists = prefix
    const bracketParts: string[] = []
    const bracketPattern = /[【\[]([^】\]]+)[】\]]/gu
    let bracket: RegExpExecArray | null
    while ((bracket = bracketPattern.exec(prefix)) !== null) {
      bracketParts.push(bracket[1])
    }
    if (bracketParts.length > 0) rawArtists = bracketParts.join('|')
    let artists = splitArtists(rawArtists)
      .filter(artist => !quotedWorks.has(artist.toLowerCase()))
      .filter(artist => !GENERIC_BRACKET.test(artist))
    const titleCoverArtists = coverFromTitle(title.slice((titleSong.index ?? 0) + titleSong[0].length))
    if (titleCoverArtists.length > 0) artists = titleCoverArtists
    return {song: song || null, songAlias: null, artists, parsedBy: 'title'}
  }

  const desc = meta.desc ?? ''
  const descMatch = desc.match(/(?:使用)?(?:歌曲|曲子|歌名|曲名|曲目)\s*[:：]\s*([^\n]+?)\s+[-–—]\s+([^\n]+)/)
  if (descMatch) {
    const rawSong = descMatch[1].trim()
    const paren = rawSong.match(/^(.+?)\s*[（(](.+?)[）)]$/)
    const song = (paren ? paren[1] : rawSong).trim()
    const songAlias = paren ? paren[2].trim() : null
    const coverCredit = creditArtists(desc, '翻唱|Covered\\s+by|Cover(?:\\s+|\\.)?by')
    const vocalCredit = creditArtists(desc, '演唱|歌手|VOCAL|Vocals?')
    const artists = coverCredit.length > 0
      ? coverCredit
      : vocalCredit.length > 0
        ? vocalCredit
        : splitArtists(descMatch[2])
    return {song: song || null, songAlias, artists, parsedBy: 'desc'}
  }

  const fieldSong = desc.match(/^\s*TITLE\s*[:：]\s*(.+)$/im)
  const fieldArtist = desc.match(/^\s*ARTIST\s*[:：]\s*(.+)$/im)
  if (fieldSong && fieldArtist) {
    const song = cleanFieldsSong(fieldSong[1])
    const artists = splitArtists(fieldArtist[1])
    if (song || artists.length > 0) {
      return {song: song || null, songAlias: null, artists, parsedBy: 'desc-fields'}
    }
  }

  const labeledSong = desc.match(/^\s*(?:曲名|歌名|歌曲|曲子|曲目)\s*[:：]\s*(.+)$/im)
  if (labeledSong) {
    const song = labeledSong[1].trim()
    const coverRoles = creditArtists(desc, '翻唱|Covered\\s+by|Cover(?:\\s+|\\.)?by')
    const performerRoles = creditArtists(desc, '原曲曲师|原曲作者|曲师|演唱|歌手|VOCAL|Vocals?|Remix|Remixer')
    const originalRoles = creditArtists(desc, '原唱|原曲原唱|原曲歌手')
    const artists = coverRoles.length > 0
      ? coverRoles
      : performerRoles.length > 0
        ? performerRoles
        : originalRoles
    return {
      song: song || null,
      songAlias: null,
      artists: unique(artists),
      parsedBy: 'desc-labeled'
    }
  }

  for (const line of desc.split(/\r?\n/u)) {
    const cleanedLine = stripBracketTags(line)
    const descDash = cleanedLine.match(/^(.+?)\s+[-–—]\s+(.+)$/u)
    if (!descDash) continue
    const leftTags = usefulTagsIn(descDash[1], meta.tags ?? [])
    const rightTags = usefulTagsIn(descDash[2], meta.tags ?? [])
    if (leftTags.length > 0 && rightTags.length > 0) {
      return {
        song: leftTags[leftTags.length - 1],
        songAlias: null,
        artists: rightTags.slice(0, 8),
        parsedBy: 'desc-tags-dash'
      }
    }
  }

  const creditSong = desc.match(/《([^《》]+)》/)
  const creditCover = creditArtists(desc, '翻唱|Covered\\s+by|Cover(?:\\s+|\\.)?by')
  const creditVocal = creditArtists(desc, '演唱|歌手|VOCAL|Vocals?')
  const creditOriginal = creditArtists(desc, '原唱')
  if (creditSong && (creditCover.length > 0 || creditVocal.length > 0 || creditOriginal.length > 0)) {
    const song = creditSong[1].trim()
    const artists = creditCover.length > 0
      ? creditCover
      : creditVocal.length > 0
        ? creditVocal
        : creditOriginal
    return {song: song || null, songAlias: null, artists, parsedBy: 'desc-credits'}
  }

  const stripped = stripBracketTags(title)
  const dashMatch = stripped.match(/^(.+?)\s+[-–—]\s+(.+)$/u)
  if (dashMatch) {
    const leftTags = usefulTagsIn(dashMatch[1], meta.tags ?? [])
    const rightTags = usefulTagsIn(dashMatch[2], meta.tags ?? [])
    if (leftTags.length > 0 && rightTags.length > 0) {
      return {
        song: leftTags[leftTags.length - 1],
        songAlias: null,
        artists: rightTags.slice(0, 8),
        parsedBy: 'title-tags-dash'
      }
    }
    const artists = splitArtists(dashMatch[1])
    let songText = dashMatch[2]
      .replace(/\s*[（(][^（()）]*(?:音楽|音乐|Music|作詞|作词|作曲|編曲|编曲|Vocal|CV|演唱|歌)[^（()）]*[）)]\s*$/iu, '')
      .replace(/\s*[（(\[【][^（()）\[\]【】]*(?:official\s*(?:lyric|music)?\s*video|lyric\s*video|music\s*video|official\s*audio|audio|\bmv\b|\bpv\b|4k|hd|lyric)[^（()）\[\]【】]*[）)\]】]\s*$/iu, '')
      .trim()
    const featMatch = songText.match(/^(.+?)\s+(?:feat\.?|ft\.?)\s+(.+)$/iu)
    if (featMatch) {
      songText = featMatch[1].trim()
      artists.push(...splitArtists(featMatch[2]))
    }
    const uniqueArtists = unique(artists)
    if (uniqueArtists.length > 0 && songText.length > 0 && uniqueArtists.length <= 8) {
      return {song: songText, songAlias: null, artists: uniqueArtists, parsedBy: 'title-dash'}
    }
  }

  const slashMatch = stripped.match(/^(.+?)\s+[\/／]\s+(.+)$/u)
  if (slashMatch) {
    const song = slashMatch[1].trim()
    const artists = splitArtists(slashMatch[2])
    const rightTags = usefulTagsIn(slashMatch[2], meta.tags ?? [])
    if (song && artists.length > 0 && artists.length <= 8 && (rightTags.length > 0 || artists.length <= 4)) {
      return {song, songAlias: null, artists, parsedBy: 'title-slash'}
    }
  }

  const tightDash = stripped.match(/^([^\s\-–—]{1,20})[-–—]([^\-–—].*)$/u)
  if (tightDash) {
    const artist = tightDash[1].trim()
    const song = tightDash[2].trim()
    if (artist && song) {
      return {song, songAlias: null, artists: [artist], parsedBy: 'title-dash-tight'}
    }
  }

  const leadBracket = title.match(/^[【\[]\s*([^】\]]+?)\s*[】\]]\s*/u)
  if (leadBracket) {
    const remainder = title.slice(leadBracket[0].length).trim()
    const segments = remainder
      .split(/[|｜]/u)
      .map(segment => segment.trim())
      .filter(Boolean)
    const rawSongSegment = segments.find(segment => !DESCRIPTOR_SEGMENT.test(segment))
    if (rawSongSegment) {
      const songSegment = cleanerTitleSegment(rawSongSegment)
      if (songSegment) {
        let artists = bracketArtist(leadBracket[1], meta.tags ?? [])
        const titleCoverArtists = coverFromTitle(title)
        if (titleCoverArtists.length > 0) artists = titleCoverArtists
        return {song: songSegment, songAlias: null, artists, parsedBy: 'title-bracket'}
      }
    }
  }

  return {song: null, songAlias: null, artists: [], parsedBy: null}
}
