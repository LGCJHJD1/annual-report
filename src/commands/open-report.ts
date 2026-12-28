import {defineCommand} from '@bilimusic/vite-bmplugin/command'
import {currentYear} from '../report/stats.ts'

export default defineCommand({
  title: '查看年度听歌报告',
  description: '回顾这一年的听歌足迹',
  handler: async sdk => {
    await sdk.views.open('report', {year: currentYear()})
  }
})
