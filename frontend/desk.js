// 生产图册入口：页面全部交互与取证逻辑在 src/catalog/desk-app.ts，
// 剖面分包本身仍是点击后才加载的 /profile.js（见 vite.config.ts 的模拟供应中间件）。
import { mountCatalogDesk } from './src/catalog/desk-app'

void mountCatalogDesk()
