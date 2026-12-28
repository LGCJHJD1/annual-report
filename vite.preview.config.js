import {defineConfig} from 'vite'
import {svelte} from '@sveltejs/vite-plugin-svelte'

// 仅用于浏览器本地预览：不加载 bilimusic 构建适配器，页面使用模拟宿主数据。
export default defineConfig({
  plugins: [svelte()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true
  },
  preview: {
    host: '127.0.0.1',
    port: 5173
  }
})
