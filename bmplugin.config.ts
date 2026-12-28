import {defineBmpluginConfig} from '@bilimusic/vite-bmplugin/config'

export default defineBmpluginConfig({
  manifest: {
    id: 'lgcjhjd.annual-report',
    minAppVersion: '0.6.0',
    platforms: ['windows', 'macos', 'linux', 'ios', 'android', 'car', 'harmony'],
    permissions: [
      'views.open',
      'views.contribute',
      'statistics.read',
      'downloads.read',
      'player.read',
      {name: 'files.write', required: false},
      {name: 'clipboard.write', required: false},
      {
        name: 'http.request',
        scope: {
          allow: [
            {methods: ['GET'], origin: 'https://api.bilibili.com', pathPrefix: '/x/web-interface/view'},
            {methods: ['GET'], origin: 'https://api.bilibili.com', pathPrefix: '/x/tag/archive/tags'},
            {methods: ['GET'], origin: 'https://api.bilibili.com', pathPrefix: '/x/player/v2'},
            {methods: ['GET'], origin: 'https://i0.hdslb.com', pathPrefix: '/bfs/'},
            {methods: ['GET'], origin: 'https://i1.hdslb.com', pathPrefix: '/bfs/'},
            {methods: ['GET'], origin: 'https://i2.hdslb.com', pathPrefix: '/bfs/'}
          ]
        }
      }
    ],
    contributes: {
      commands: [
        {
          id: 'open-report',
          title: '查看年度听歌报告',
          description: '回顾这一年的听歌足迹',
          placements: ['commandPalette', 'player.toolbar', 'plugin.tools']
        }
      ],
      slots: [
        {
          id: 'annual-report-entry',
          placement: 'explore.cards',
          template: 'card',
          title: '年度听歌报告',
          command: 'open-report'
        }
      ]
    }
  },
  marketplace: {
    name: '年度听歌报告',
    description: '像网易云、QQ 音乐年度报告一样，用数据回顾你这一年在 BiliMusic 的听歌足迹：年度歌单、最爱歌手、下载榜、听歌日历、高光时刻，还能生成分享长图。',
    category: 'tool',
    keywords: ['年度报告', '听歌统计', '年度总结', '分享']
  },
  publish: {
    registryRepo: 'licpp/BiliMusic-Plugins',
    releaseRepo: 'LGCJHJD1/annual-report',
    changelog: [
      '新增「下载榜」页面：按当前设备已完成下载的歌曲数汇总歌手排行，需要 downloads.read 权限。',
      '年度报告统一使用宿主统计；移除自建播放计时与「本机启用以来」附录页，仅保留歌曲/歌手/封面识别与标题清洗缓存。',
      '年度单曲与排行支持显示合集视频章节信息（读取 B 站 player/v2 的 view_points）。',
      '顶栏新增全屏按钮（标准 Fullscreen API，失败时提示使用系统全屏/横屏）。',
      '修复无数据年份切换后无法返回的问题，修复英文歌手名竖排显示，完善冬季统计范围。'
    ]
  }
})
