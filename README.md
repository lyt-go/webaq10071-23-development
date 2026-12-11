# 加载时序图

登记页面加载时序剖面，记录首次加载至交互就绪的完整资源序列。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 加载序列 | `timeline` | 加载序列 | 页面路径、起始时刻、就绪时刻 |
| DNS解析 | `dns` | DNS解析 | 解析域名、解析耗时、返回地址 |
| TCP连接 | `tcp` | TCP连接 | 目标地址、握手耗时、复用标记 |
| TLS握手 | `ssl` | TLS握手 | 证书域名、协议版本、握手耗时 |
| 首字节时间 | `ttfb` | 首字节时间 | 请求URL、TTFB毫秒、服务响应 |
| 首次绘制 | `fcp` | 首次绘制 | 绘制元素、绘制时刻、屏幕占比 |
| 最大绘制 | `lcp` | 最大绘制 | 元素标签、呈现时刻、加载来源 |
| 首次输入 | `fid` | 首次输入 | 事件类型、输入延迟、处理耗时 |
| 交互就绪 | `tti` | 交互就绪 | 就绪时刻、长任务数、阻塞因素 |
| 慢资源 | `slow` | 慢资源 | 资源路径、加载耗时、阻塞影响 |
| 加载优先级 | `priority` | 加载优先级 | 资源路径、请求优先级、获取次序 |
| 阻塞清单 | `block` | 阻塞清单 | 阻塞资源、阻塞类型、阻塞时长 |
| 渲染阶段 | `render` | 渲染阶段 | 阶段名称、开始时刻、结束时刻 |
| 内存回收 | `gc` | 内存回收 | 回收类型、回收时刻、释放体积 |
| 事件处理 | `event` | 事件处理 | 事件类型、捕获时间、处理耗时 |
| 聚合分析 | `summary` | 聚合分析 | 页面路径、采样次数、中位耗时 |
| 阈值监控 | `threshold` | 阈值监控 | 指标名称、预设阈值、达标判定 |
| 导出报告 | `export` | 导出报告 | 报告格式、覆盖日期、生成时刻 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `load-timeline:entries` 这一项，或调用 `resetModule(模块)`。

## 生产图册 · 剖面分包发布归属取证

工作台侧栏「发布复核」（路由 `/release-review`，别名 `/release`、`/attribution` 等）与
独立图册页 `frontend/desk.html`（侧栏「查阅路线图册」或首页链接进入）共同完成
「实际剖面响应的发布归属取证」。

### 复现的场景

1. 打开图册首页（`/desk.html`）浏览阶段**不会请求**剖面分包 `/profile.js`，实际请求数为 0。
2. 第一次点击「查看沿线剖面」才发起 `/profile.js`；模拟服务端（`vite.config.ts` 内的
   `catalogReleaseSim` 插件，dev 与 `vite preview` 均生效）让响应等待约 1.8 秒。
3. 等待期间点击「模拟切换发布」（`data-testid="switch-release"`），服务端在响应兑现时
   按切换后的当前发布读取分包：旧发布 `profile.js`（三段：北坡/山脊/东谷）或候选发布
   `profile-candidate.js`（四段，新增西垭口）。
4. 浏览器收到的响应带 `X-Catalog-Release-Id` / `X-Catalog-Version` 响应头，分包体内还有
   `PROFILE_RELEASE` 标记与段签名；旧图册按原打开的观测资格仍渲染三段，取证记录判定为
   **跨版混合**。另有「无归属标记」诊断开关可复现**原版未证实**分支。

### 数据与页面

- 共享领域与存储在 `frontend/src/catalog/`：`releases.ts`（发布清单/对照判定）、
  `forensics-store.ts`（localStorage 键 `catalog-release:forensics:v1`、种子验收单与
  旧发布达标证据、两条交付路径、复测与放量结论）、`catalog-loader.ts`（真实请求与取证）、
  `desk-app.ts`（图册页交互与历史面板）。
- 图册页底部「发布归属核对」面板在刷新/重开后仍可查回每次打开、实际加载来源与复测状态；
  面板按钮可按当前资格发起干净复测并跳回图册执行。
- 「发布复核」页提供：统计卡、放量验收单（路径一＝混合观测仅作切换诊断并发起候选单独复测；
  路径二＝暂停原请求直到完全归属测量再交付，两条路径都会显式给出「此时能不能继续放量」）、
  加载序列的发布对照核查链、按发布/判定筛选的剖面加载测量表、复测任务表与取证 JSON 导出。
- 浏览器控制台可使用 `window.__CATALOG_FORENSICS__`（`getState/reset/deliverAsDiagnostic/
  pauseOriginal/confirmRollout` 等）核对或驱动取证数据。
- 想回到取证初始数据：在发布复核页点「重置取证数据」，或清掉
  `catalog-release:forensics:v1`。
