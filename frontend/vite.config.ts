import { fileURLToPath, URL } from 'node:url'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from 'vite'
import vue from '@vitejs/plugin-vue'

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。

// ========== 生产图册「剖面分包」发布供应模拟 ==========
//
// 图册页（desk.html）第一次点击「查看沿线剖面」时，会请求 /profile.js 这个
// 剖面分包。该中间件把 /profile.js 模拟成由「当前发布」供应的分包：
//   * 请求到达后先保持 SIM_DEFAULT_DELAY_MS 的响应等待（可由请求头
//     X-Catalog-Sim-Delay 按次覆盖，干净复测用短延迟）；
//   * 等待期间可以通过 /__catalog-sim/switch 切换服务端当前发布；
//   * 响应在延迟结束后才读取「切换后的当前发布」对应的分包文件，
//     因此一次在途请求可能拿到新发布供应的分包 —— 真实复现
//     「旧页面等待分包期间切换发布，浏览器收到新发布供应分包」的场景；
//   * 响应头 X-Catalog-Release-Id / X-Catalog-Version 是实际响应归属的
//     取证依据，分包文件体内的 PROFILE_RELEASE 标记是第二重证据。
//
// 同一插件同时挂到 dev server 与 preview server，npm run dev / build+preview
// 两种运行方式都能复现。

type SupplyKey = 'old' | 'candidate'

interface SimSwitchLogItem {
  at: string
  from: SupplyKey | null
  to: SupplyKey
  source: string
}

interface CatalogSimState {
  active: SupplyKey
  switchCount: number
  updatedAt: string
  log: SimSwitchLogItem[]
}

const SIM_DEFAULT_DELAY_MS = 1800
const SIM_MAX_DELAY_MS = 10000

const RELEASE_SUPPLY: Record<
  SupplyKey,
  { file: string; releaseId: string; version: string }
> = {
  old: { file: 'profile.js', releaseId: 'rel-old-v2-3-1', version: 'v2.3.1' },
  candidate: {
    file: 'profile-candidate.js',
    releaseId: 'rel-cand-v2-4-0',
    version: 'v2.4.0',
  },
}

/** 兼容供应键（old/candidate）、发布 id、版本号与中文短名。 */
function normalizeSupply(raw: string | null | undefined): SupplyKey | null {
  if (!raw) return null
  const value = String(raw).trim().toLowerCase()
  if (value === 'candidate' || value === 'rel-cand-v2-4-0' || value.includes('2.4') || value.includes('候选')) {
    return 'candidate'
  }
  if (value === 'old' || value === 'rel-old-v2-3-1' || value.includes('2.3') || value.includes('旧')) {
    return 'old'
  }
  return null
}

function sendJson(res: { setHeader: (k: string, v: string) => void; end: (b?: string) => void; statusCode: number }, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

function catalogReleaseSimPlugin(rootDir: string): Plugin {
  const state: CatalogSimState = {
    active: 'old',
    switchCount: 0,
    updatedAt: new Date().toISOString(),
    log: [],
  }

  const middleware = (req: any, res: any, next: () => void) => {
    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
    const pathname = requestUrl.pathname
    const method = req.method ?? 'GET'

    // 查询模拟状态
    if (pathname === '/__catalog-sim/state' && method === 'GET') {
      sendJson(res, 200, { ok: true, state })
      return
    }

    // 切换当前发布供应（UI 按钮走 POST JSON，也兼容 GET ?to=）
    if (pathname === '/__catalog-sim/switch') {
      const applySwitch = (rawTo: string | null, source: string) => {
        const target = normalizeSupply(rawTo) ?? state.active
        const from = state.active
        if (target !== from) {
          state.active = target
          state.switchCount += 1
          state.updatedAt = new Date().toISOString()
          state.log.push({ at: state.updatedAt, from, to: target, source })
        }
        sendJson(res, 200, { ok: true, state })
      }

      if (method === 'GET') {
        applySwitch(requestUrl.searchParams.get('to'), 'ui-get')
        return
      }
      if (method === 'POST') {
        let body = ''
        req.on('data', (chunk: Buffer | string) => {
          body += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
        })
        req.on('end', () => {
          let to = requestUrl.searchParams.get('to')
          let source = 'ui-post'
          try {
            const parsed = body ? (JSON.parse(body) as { to?: string; source?: string }) : {}
            if (parsed.to) to = parsed.to
            if (parsed.source) source = String(parsed.source)
          } catch {
            // 非 JSON 体时忽略，使用 query 参数
          }
          applySwitch(to, source)
        })
        return
      }
    }

    // 剖面分包：带延迟的发布供应响应
    if (pathname === '/profile.js' && (method === 'GET' || method === 'HEAD')) {
      const mode =
        String(req.headers['x-catalog-sim-mode'] ?? requestUrl.searchParams.get('simMode') ?? 'normal') ||
        'normal'
      const delayRaw = Number(req.headers['x-catalog-sim-delay'] ?? requestUrl.searchParams.get('delay'))
      const delayMs = Number.isFinite(delayRaw) && delayRaw > 0
        ? Math.min(Math.round(delayRaw), SIM_MAX_DELAY_MS)
        : SIM_DEFAULT_DELAY_MS

      setTimeout(async () => {
        try {
          // 注意：发布归属在响应兑现时读取，而不是请求到达时 —— 这样在途等待
          // 期间的切换才会改变本次响应的实际供应版本。
          const supplyKey = state.active
          const supply = RELEASE_SUPPLY[supplyKey]
          const file = mode === 'unverified' ? 'profile-unverified.js' : supply.file
          const content = await readFile(path.join(rootDir, file), 'utf8')

          res.statusCode = 200
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.setHeader('X-Catalog-Sim', '1')
          res.setHeader('X-Catalog-Sim-Delay-Ms', String(delayMs))
          res.setHeader('X-Catalog-Sim-Resolved-At', new Date().toISOString())
          res.setHeader('X-Catalog-Supply-Key', supplyKey)
          if (mode !== 'unverified') {
            res.setHeader('X-Catalog-Release-Id', supply.releaseId)
            res.setHeader('X-Catalog-Version', supply.version)
          }
          res.end(method === 'HEAD' ? undefined : content)
        } catch (error) {
          sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
        }
      }, delayMs)
      return
    }

    next()
  }

  return {
    name: 'catalog-release-sim',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(middleware as never)
    },
    configurePreviewServer(server: PreviewServer) {
      server.middlewares.use(middleware as never)
    },
  }
}

export default defineConfig({
  plugins: [vue(), catalogReleaseSimPlugin(fileURLToPath(new URL('.', import.meta.url)))],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: { input: { app: 'index.html', desk: 'desk.html' } },
    sourcemap: false,
  },
})
