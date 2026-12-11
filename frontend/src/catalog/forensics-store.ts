/**
 * 剖面发布归属取证本地数据层。
 *
 * 图册页（原生 JS 入口 desk.js -> desk-app.ts）与工作台「发布复核」页
 * （ReleaseReviewView.vue）共用同一个 localStorage 键，因此：
 *   - 图册里跑出的每次剖面请求/切换/测量都会落盘；
 *   - 刷新或重新打开图册、再打开发布复核页，都能查回同一条核查链；
 *   - 复核动作（两条交付路径、复测、放量决定）也统一落盘。
 */

import {
  ATTRIBUTION_LABEL,
  RELEASES,
  compareAttribution,
  isReleaseId,
  releaseLabel,
  type AttributionVerdict,
  type ReleaseId,
  type Segment,
} from './releases'

export const FORENSICS_STORAGE_KEY = 'catalog-release:forensics:v1'

/** 本次任务主线核查链：种子验收单与图册默认打开都挂在这条链上。 */
export const CANONICAL_CHAIN_ID = 'CHAIN-CATALOG-20261211'
export const CANONICAL_ACCEPTANCE_ID = 'ACC-20261211-007'

export type OpenEntrySource = 'catalog-home' | 'reopen' | 'retest' | 'query'
export type OpenStatus = 'browsing' | 'loading' | 'resolved' | 'mixed' | 'error'

export interface CatalogOpen {
  id: string
  chainId: string
  acceptanceId: string | null
  openedAt: number
  pageUrl: string
  entrySource: OpenEntrySource
  /** 原次查看采用的观测资格：打开/点击时图册所属发布。 */
  qualifiedRelease: ReleaseId
  /** 本次打开期间实际发出的剖面分包请求数（首页浏览阶段必须为 0）。 */
  profileRequestCount: number
  status: OpenStatus
  measurementIds: string[]
  switchEventIds: string[]
  retestTaskId: string | null
}

export type AttributionSource = 'response-header' | 'module-marker' | 'segment-signature' | 'none'

export interface ProfileMeasurement {
  id: string
  chainId: string
  openId: string
  seqInOpen: number
  requestedUrl: string
  requestStartedAt: number
  responseEndedAt: number
  /** 从发起 fetch 到分包模块可用的墙钟耗时（含模拟等待）。 */
  durationMs: number
  /** PerformanceResourceTiming 记录的资源耗时。 */
  resourceDurationMs: number | null
  httpStatus: number
  /** 综合响应头/分包标记/段签名得到的实际发布归属。 */
  responseRelease: ReleaseId | null
  responseVersion: string | null
  attributionSource: AttributionSource
  headerRelease: ReleaseId | null
  headerVersion: string | null
  markerRelease: ReleaseId | null
  segmentCount: number
  responseSegments: Segment[]
  /** 浏览器实际渲染到 #profile 的段数与文本（旧图册可能仍显示三段）。 */
  displayedSegmentCount: number
  displayedTexts: string[]
  /** 原次查看的观测资格（快照）。 */
  qualifiedRelease: ReleaseId
  verdict: AttributionVerdict
  /** 响应等待窗口内是否发生过发布切换。 */
  crossedSwitch: boolean
  relatedSwitchIds: string[]
  thresholdMs: number
  /** 仅表示加载耗时是否数值达标；混合/未证实观测不据此办理。 */
  thresholdPass: boolean
  /** 只有完全归属且耗时达标，才是可办理的真正浏览测量。 */
  complianceEligible: boolean
  genuineBrowse: boolean
  createdAt: number
  note?: string
}

export interface SwitchEvent {
  id: string
  chainId: string
  openId: string | null
  at: number
  relativeMs: number | null
  fromRelease: ReleaseId | null
  toRelease: ReleaseId
  source: 'ui-button' | 'ui-select' | 'server-sync' | 'api'
}

export type RetestStatus = 'requested' | 'running' | 'completed' | 'cancelled'

export interface RetestTask {
  id: string
  acceptanceId: string | null
  chainId: string
  targetRelease: ReleaseId
  reason: string
  status: RetestStatus
  createdAt: number
  startedAt: number | null
  completedAt: number | null
  openId: string | null
  measurementId: string | null
  cleanAttribution: boolean | null
  thresholdPass: boolean | null
}

export type AcceptanceStatus =
  | '待复核'
  | '诊断已交付'
  | '已暂停'
  | '待放量决定'
  | '已决定'
  | '已撤回'

export type DeliveryPath = 'none' | 'diagnostic-retest' | 'pause-await-attribution' | 'clean-attribution'
export type RolloutDecision = 'undecided' | 'continue-old' | 'continue-candidate' | 'hold'

export interface AcceptanceEvent {
  at: number
  type: string
  text: string
}

export interface ReadyDecision {
  releaseId: ReleaseId
  measurementId: string
  durationMs: number
  thresholdMs: number
  pass: boolean
}

export interface AcceptanceForm {
  id: string
  chainId: string
  title: string
  requestedBy: string
  requestedAt: number
  purpose: string
  baselineRelease: ReleaseId
  candidateRelease: ReleaseId
  openId: string | null
  status: AcceptanceStatus
  deliveryPath: DeliveryPath
  rolloutDecision: RolloutDecision
  /** 本验收单核查链上直接关联的实测测量。 */
  observationIds: string[]
  /** 复核时引用的基线证据（例如标作「旧发布达标」的历史测量）。 */
  referenceMeasurementIds: string[]
  retestTaskId: string | null
  readyDecision: ReadyDecision | null
  events: AcceptanceEvent[]
}

export interface ForensicsCounters {
  open: number
  measurement: number
  switch: number
  acceptance: number
  retest: number
}

export interface ForensicsState {
  version: 1
  seededAt: number
  opens: CatalogOpen[]
  measurements: ProfileMeasurement[]
  switches: SwitchEvent[]
  acceptances: AcceptanceForm[]
  retests: RetestTask[]
  counters: ForensicsCounters
}

export interface ActionResult {
  ok: boolean
  message: string
}

// ---------------------------------------------------------------------------
// 种子数据：既有的旧发布达标取证 + 复核人已经发起、等待本次混合核对的验收单
// ---------------------------------------------------------------------------

const SEED_OLD_AT = Date.parse('2026-12-10T14:02:11+08:00')
const SEED_CAND_AT = Date.parse('2026-12-11T09:15:40+08:00')
const SEED_ACC_AT = Date.parse('2026-12-11T09:20:00+08:00')

function seedOldMeasurement(): ProfileMeasurement {
  return {
    id: 'PM-SEED-OLD-01',
    chainId: 'CHAIN-SEED-OLD',
    openId: 'OPEN-SEED-OLD-01',
    seqInOpen: 1,
    requestedUrl: '/profile.js',
    requestStartedAt: SEED_OLD_AT,
    responseEndedAt: SEED_OLD_AT + 842,
    durationMs: 842,
    resourceDurationMs: 838,
    httpStatus: 200,
    responseRelease: 'rel-old-v2-3-1',
    responseVersion: 'v2.3.1',
    attributionSource: 'response-header',
    headerRelease: 'rel-old-v2-3-1',
    headerVersion: 'v2.3.1',
    markerRelease: 'rel-old-v2-3-1',
    segmentCount: 3,
    responseSegments: RELEASES['rel-old-v2-3-1'].segments.map((s) => ({ ...s })),
    displayedSegmentCount: 3,
    displayedTexts: [
      '北坡：116 至 238 米',
      '山脊：238 至 351 米',
      '东谷：351 至 127 米',
    ],
    qualifiedRelease: 'rel-old-v2-3-1',
    verdict: 'fully-attributed',
    crossedSwitch: false,
    relatedSwitchIds: [],
    thresholdMs: 1500,
    thresholdPass: true,
    complianceEligible: true,
    genuineBrowse: true,
    createdAt: SEED_OLD_AT + 842,
    note: '标作「旧发布达标」的观察：响应头 X-Catalog-Release-Id、分包 PROFILE_RELEASE 标记与三段段签名全部指向旧发布 v2.3.1，实测 842ms 低于 1500ms 阈值。该观察实际来自旧发布，是可办理的真正浏览。',
  }
}

function seedCandidateMeasurement(): ProfileMeasurement {
  return {
    id: 'PM-SEED-CAND-01',
    chainId: 'CHAIN-SEED-CAND',
    openId: 'OPEN-SEED-CAND-01',
    seqInOpen: 1,
    requestedUrl: '/profile.js',
    requestStartedAt: SEED_CAND_AT,
    responseEndedAt: SEED_CAND_AT + 1760,
    durationMs: 1760,
    resourceDurationMs: 1755,
    httpStatus: 200,
    responseRelease: 'rel-cand-v2-4-0',
    responseVersion: 'v2.4.0',
    attributionSource: 'response-header',
    headerRelease: 'rel-cand-v2-4-0',
    headerVersion: 'v2.4.0',
    markerRelease: 'rel-cand-v2-4-0',
    segmentCount: 4,
    responseSegments: RELEASES['rel-cand-v2-4-0'].segments.map((s) => ({ ...s })),
    displayedSegmentCount: 4,
    displayedTexts: [
      '北坡：116 至 238 米',
      '山脊：238 至 351 米',
      '东谷：351 至 430 米',
      '西垭口：430 至 612 米',
    ],
    qualifiedRelease: 'rel-cand-v2-4-0',
    verdict: 'fully-attributed',
    crossedSwitch: false,
    relatedSwitchIds: [],
    thresholdMs: 1500,
    thresholdPass: false,
    complianceEligible: false,
    genuineBrowse: false,
    createdAt: SEED_CAND_AT + 1760,
    note: '候选 v2.4.0 早期干净采样：归属完全一致，但剖面分包加载 1760ms 超过 1500ms 阈值，需以单独复测确认优化后的供应表现。',
  }
}

function buildSeedState(): ForensicsState {
  const oldMeasurement = seedOldMeasurement()
  const candidateMeasurement = seedCandidateMeasurement()

  const oldOpen: CatalogOpen = {
    id: 'OPEN-SEED-OLD-01',
    chainId: 'CHAIN-SEED-OLD',
    acceptanceId: 'ACC-20261210-OLD',
    openedAt: SEED_OLD_AT - 1200,
    pageUrl: '/desk.html',
    entrySource: 'catalog-home',
    qualifiedRelease: 'rel-old-v2-3-1',
    profileRequestCount: 1,
    status: 'resolved',
    measurementIds: [oldMeasurement.id],
    switchEventIds: [],
    retestTaskId: null,
  }

  const candidateOpen: CatalogOpen = {
    id: 'OPEN-SEED-CAND-01',
    chainId: 'CHAIN-SEED-CAND',
    acceptanceId: null,
    openedAt: SEED_CAND_AT - 900,
    pageUrl: '/desk.html?release=rel-cand-v2-4-0',
    entrySource: 'query',
    qualifiedRelease: 'rel-cand-v2-4-0',
    profileRequestCount: 1,
    status: 'resolved',
    measurementIds: [candidateMeasurement.id],
    switchEventIds: [],
    retestTaskId: null,
  }

  const oldAcceptance: AcceptanceForm = {
    id: 'ACC-20261210-OLD',
    chainId: 'CHAIN-SEED-OLD',
    title: '北岭图册旧发布 v2.3.1 放量验收单',
    requestedBy: '周岚（发布复核人）',
    requestedAt: Date.parse('2026-12-10T15:00:00+08:00'),
    purpose: '核对旧发布剖面分包的实际加载来源与达标情况，作为 v2.3.1 继续放量依据。',
    baselineRelease: 'rel-old-v2-3-1',
    candidateRelease: 'rel-cand-v2-4-0',
    openId: oldOpen.id,
    status: '已决定',
    deliveryPath: 'clean-attribution',
    rolloutDecision: 'continue-old',
    observationIds: [oldMeasurement.id],
    referenceMeasurementIds: [oldMeasurement.id],
    retestTaskId: null,
    readyDecision: {
      releaseId: 'rel-old-v2-3-1',
      measurementId: oldMeasurement.id,
      durationMs: 842,
      thresholdMs: 1500,
      pass: true,
    },
    events: [
      { at: Date.parse('2026-12-10T15:00:00+08:00'), type: 'requested', text: '复核人发起旧发布放量验收单。' },
      { at: SEED_OLD_AT + 842, type: 'attribution-confirmed', text: 'PM-SEED-OLD-01 经响应头、分包标记与段签名三重核对，实际来自旧发布 v2.3.1。' },
      { at: Date.parse('2026-12-10T16:10:00+08:00'), type: 'decided', text: '验收通过：旧发布完全归属测量 842ms 达标，确认旧发布可继续放量。' },
    ],
  }

  const liveAcceptance: AcceptanceForm = {
    id: CANONICAL_ACCEPTANCE_ID,
    chainId: CANONICAL_CHAIN_ID,
    title: '北岭图册剖面发布归属验收单（v2.4.0 放量判断）',
    requestedBy: '周岚（发布复核人）',
    requestedAt: SEED_ACC_AT,
    purpose:
      '生产图册第一次点击查看剖面、在分包响应等待期间模拟切换到不同发布，需核对实际剖面响应的发布归属与原次查看的观测资格，据此决定候选 v2.4.0 是否继续放量。',
    baselineRelease: 'rel-old-v2-3-1',
    candidateRelease: 'rel-cand-v2-4-0',
    openId: null,
    status: '待复核',
    deliveryPath: 'none',
    rolloutDecision: 'undecided',
    observationIds: [],
    referenceMeasurementIds: ['PM-SEED-OLD-01'],
    retestTaskId: null,
    readyDecision: null,
    events: [
      {
        at: SEED_ACC_AT,
        type: 'requested',
        text: '复核人已请求验收单：同一次打开在旧页面等待分包期间切换发布，需要发布归属取证后再决定是否继续放量。',
      },
    ],
  }

  return {
    version: 1,
    seededAt: Date.now(),
    opens: [oldOpen, candidateOpen],
    measurements: [oldMeasurement, candidateMeasurement],
    switches: [],
    acceptances: [oldAcceptance, liveAcceptance],
    retests: [],
    counters: { open: 0, measurement: 0, switch: 0, acceptance: 0, retest: 0 },
  }
}

// ---------------------------------------------------------------------------
// 持久化与订阅
// ---------------------------------------------------------------------------

let state: ForensicsState | null = null
const listeners = new Set<() => void>()

function storageAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function loadState(): ForensicsState {
  if (state) return state
  if (!storageAvailable()) {
    state = buildSeedState()
    return state
  }
  const raw = window.localStorage.getItem(FORENSICS_STORAGE_KEY)
  if (!raw) {
    state = buildSeedState()
    persistState()
    return state
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ForensicsState>
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.opens) || !Array.isArray(parsed.measurements)) {
      throw new Error('取证数据格式无效')
    }
    const seed = buildSeedState()
    state = {
      ...seed,
      ...parsed,
      counters: { ...seed.counters, ...(parsed.counters ?? {}) },
    }
  } catch {
    state = buildSeedState()
    persistState()
  }
  return state
}

function persistState(): void {
  if (!state || !storageAvailable()) return
  try {
    window.localStorage.setItem(FORENSICS_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 存储空间不足或隐私模式下退化为内存态，页面内仍可核对。
  }
}

function emitChange(): void {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      /* 订阅方异常不影响落盘 */
    }
  }
}

function commit(mutator: (draft: ForensicsState) => void): ForensicsState {
  const current = loadState()
  mutator(current)
  persistState()
  emitChange()
  return current
}

export function getForensicsState(): ForensicsState {
  return loadState()
}

export function subscribeForensics(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetForensics(): ForensicsState {
  state = buildSeedState()
  persistState()
  emitChange()
  return state
}

function nextId(prefix: string, sequence: number): string {
  const now = new Date()
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  return `${prefix}-${ymd}-${String(sequence).padStart(4, '0')}`
}

function findOpen(s: ForensicsState, openId: string | null | undefined): CatalogOpen | undefined {
  if (!openId) return undefined
  return s.opens.find((open) => open.id === openId)
}

// ---------------------------------------------------------------------------
// 图册侧写入
// ---------------------------------------------------------------------------

export interface EnsureOpenInput {
  qualifiedRelease: ReleaseId
  entrySource?: OpenEntrySource
  chainId?: string | null
  retestTaskId?: string | null
  pageUrl?: string
  openedAt?: number
}

export function ensureCatalogOpen(input: EnsureOpenInput): CatalogOpen {
  const s = loadState()
  let chainId = input.chainId?.trim() || ''
  let acceptanceId: string | null = null

  if (!chainId) {
    // 默认把图册的常规首次查看挂到复核人已经发起的那条待复核验收单核查链。
    const pending =
      s.acceptances.find((acc) => acc.status === '待复核' && acc.chainId === CANONICAL_CHAIN_ID) ??
      s.acceptances.find((acc) => acc.status === '待复核')
    if (pending) {
      chainId = pending.chainId
      acceptanceId = pending.id
    } else {
      chainId = `CHAIN-${Date.now().toString(36).toUpperCase()}`
    }
  } else {
    const linked = s.acceptances.find((acc) => acc.chainId === chainId)
    if (linked) acceptanceId = linked.id
  }

  const sequence = s.counters.open + 1
  const open: CatalogOpen = {
    id: nextId('OPEN', sequence),
    chainId,
    acceptanceId,
    openedAt: input.openedAt ?? Date.now(),
    pageUrl:
      input.pageUrl ??
      (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/desk.html'),
    entrySource: input.entrySource ?? 'catalog-home',
    qualifiedRelease: input.qualifiedRelease,
    profileRequestCount: 0,
    status: 'browsing',
    measurementIds: [],
    switchEventIds: [],
    retestTaskId: input.retestTaskId ?? null,
  }

  commit((draft) => {
    draft.opens.push(open)
    draft.counters.open = sequence
    if (open.retestTaskId) {
      const task = draft.retests.find((item) => item.id === open.retestTaskId)
      if (task) {
        task.openId = open.id
        task.status = 'running'
        task.startedAt = Date.now()
      }
    }
    const acceptance = draft.acceptances.find((acc) => acc.id === acceptanceId)
    if (acceptance && !acceptance.openId) acceptance.openId = open.id
  })

  return open
}

export interface RecordSwitchInput {
  openId?: string | null
  fromRelease?: ReleaseId | null
  toRelease: ReleaseId
  source?: SwitchEvent['source']
  at?: number
  relativeMs?: number | null
}

export function recordSwitchEvent(input: RecordSwitchInput): SwitchEvent {
  const s = loadState()
  const open = findOpen(s, input.openId)
  const sequence = s.counters.switch + 1
  const event: SwitchEvent = {
    id: nextId('SW', sequence),
    chainId: open?.chainId ?? CANONICAL_CHAIN_ID,
    openId: input.openId ?? null,
    at: input.at ?? Date.now(),
    relativeMs: input.relativeMs ?? (open ? Math.max(0, (input.at ?? Date.now()) - open.openedAt) : null),
    fromRelease: input.fromRelease ?? null,
    toRelease: input.toRelease,
    source: input.source ?? 'ui-button',
  }

  commit((draft) => {
    draft.switches.push(event)
    draft.counters.switch = sequence
    const targetOpen = draft.opens.find((item) => item.id === event.openId)
    if (targetOpen && !targetOpen.switchEventIds.includes(event.id)) {
      targetOpen.switchEventIds.push(event.id)
    }
  })
  return event
}

export type MeasurementInput = Omit<ProfileMeasurement, 'id' | 'createdAt'>

export function recordProfileMeasurement(input: MeasurementInput): ProfileMeasurement {
  const sequence = loadState().counters.measurement + 1
  const measurement: ProfileMeasurement = { ...input, id: nextId('PM', sequence), createdAt: Date.now() }

  commit((draft) => {
    draft.measurements.push(measurement)
    draft.counters.measurement = sequence

    const open = draft.opens.find((item) => item.id === measurement.openId)
    if (open) {
      open.measurementIds.push(measurement.id)
      open.profileRequestCount = open.measurementIds.length
      open.status = measurement.verdict === 'mixed-cross-release' ? 'mixed' : 'resolved'
    }

    const acceptanceId = open?.acceptanceId
    if (acceptanceId) {
      const acceptance = draft.acceptances.find((acc) => acc.id === acceptanceId)
      if (acceptance && !acceptance.observationIds.includes(measurement.id)) {
        acceptance.observationIds.push(measurement.id)
        acceptance.events.push({
          at: measurement.createdAt,
          type: 'measurement-attribution',
          text: `实测剖面响应 ${measurement.id}：原次资格=${releaseLabel(measurement.qualifiedRelease)}，实际归属=${releaseLabel(measurement.responseRelease)}，对照=${ATTRIBUTION_LABEL[measurement.verdict]}，加载 ${measurement.durationMs}ms（阈值 ${measurement.thresholdMs}ms）。`,
        })
      }
    }
  })

  return measurement
}

export function attachDisplayEvidence(
  measurementId: string,
  evidence: { displayedSegmentCount: number; displayedTexts: string[] },
): void {
  commit((draft) => {
    const measurement = draft.measurements.find((item) => item.id === measurementId)
    if (measurement) {
      measurement.displayedSegmentCount = evidence.displayedSegmentCount
      measurement.displayedTexts = evidence.displayedTexts
    }
  })
}

// ---------------------------------------------------------------------------
// 复测任务与验收单动作
// ---------------------------------------------------------------------------

export interface CreateRetestInput {
  acceptanceId?: string | null
  chainId?: string
  targetRelease: ReleaseId
  reason: string
}

export function createRetestTask(input: CreateRetestInput): RetestTask {
  const s = loadState()
  const sequence = s.counters.retest + 1
  const task: RetestTask = {
    id: nextId('RT', sequence),
    acceptanceId: input.acceptanceId ?? null,
    chainId: input.chainId ?? CANONICAL_CHAIN_ID,
    targetRelease: input.targetRelease,
    reason: input.reason,
    status: 'requested',
    createdAt: Date.now(),
    startedAt: null,
    completedAt: null,
    openId: null,
    measurementId: null,
    cleanAttribution: null,
    thresholdPass: null,
  }

  commit((draft) => {
    draft.retests.push(task)
    draft.counters.retest = sequence
    if (task.acceptanceId) {
      const acceptance = draft.acceptances.find((acc) => acc.id === task.acceptanceId)
      if (acceptance && !acceptance.retestTaskId) acceptance.retestTaskId = task.id
    }
  })
  return task
}

export function completeRetestForMeasurement(
  taskId: string,
  result: { id: string; verdict: AttributionVerdict; thresholdPass: boolean; durationMs: number },
): void {
  commit((draft) => {
    const task = draft.retests.find((item) => item.id === taskId)
    if (!task || task.status === 'completed') return
    task.status = 'completed'
    task.completedAt = Date.now()
    task.measurementId = result.id
    task.cleanAttribution = result.verdict === 'fully-attributed'
    task.thresholdPass = result.thresholdPass

    const acceptance = task.acceptanceId
      ? draft.acceptances.find((acc) => acc.id === task.acceptanceId)
      : undefined
    if (acceptance) {
      acceptance.events.push({
        at: task.completedAt,
        type: 'retest-completed',
        text: `复测 ${task.id}（目标 ${releaseLabel(task.targetRelease)}）完成：测量 ${result.id}，归属=${ATTRIBUTION_LABEL[result.verdict]}，加载 ${result.durationMs}ms，阈值达标=${result.thresholdPass ? '是' : '否'}。`,
      })
      if (task.cleanAttribution && result.thresholdPass) {
        acceptance.status = '待放量决定'
        acceptance.readyDecision = {
          releaseId: task.targetRelease,
          measurementId: result.id,
          durationMs: result.durationMs,
          thresholdMs: RELEASES[task.targetRelease].thresholdMs,
          pass: true,
        }
      } else {
        acceptance.status = '待复核'
        acceptance.readyDecision = null
      }
    }
  })
}

/** 路径一：混合观测只作为切换诊断交付，并发起候选版本单独复测。 */
export function deliverAsSwitchDiagnostic(acceptanceId: string): ActionResult {
  const s = loadState()
  const acceptance = s.acceptances.find((acc) => acc.id === acceptanceId)
  if (!acceptance) return { ok: false, message: `没有找到验收单 ${acceptanceId}` }
  if (acceptance.deliveryPath === 'diagnostic-retest') {
    return { ok: true, message: `验收单 ${acceptanceId} 已按切换诊断路径交付，复测 ${acceptance.retestTaskId ?? ''} 进行中` }
  }

  const task = createRetestTask({
    acceptanceId: acceptance.id,
    chainId: acceptance.chainId,
    targetRelease: acceptance.candidateRelease,
    reason: '混合观测仅作为切换诊断交付，发起候选版本的单独完全归属复测',
  })

  commit((draft) => {
    const acc = draft.acceptances.find((item) => item.id === acceptanceId)
    if (!acc) return
    acc.deliveryPath = 'diagnostic-retest'
    acc.status = '诊断已交付'
    acc.retestTaskId = task.id
    acc.events.push({
      at: Date.now(),
      type: 'path-diagnostic',
      text: `复核人选择路径一：本次混合观测明确只作为切换诊断交付，不作为达标证据；已发起候选 ${releaseLabel(acc.candidateRelease)} 的单独复测 ${task.id}。`,
    })
  })
  return { ok: true, message: `已按切换诊断交付，并发起候选版本复测 ${task.id}` }
}

/** 路径二：暂停原请求的验收交付，直到出现一次完全归属的浏览器测量。 */
export function pauseOriginalUntilAttributed(acceptanceId: string): ActionResult {
  const s = loadState()
  const acceptance = s.acceptances.find((acc) => acc.id === acceptanceId)
  if (!acceptance) return { ok: false, message: `没有找到验收单 ${acceptanceId}` }
  if (acceptance.deliveryPath === 'pause-await-attribution') {
    return { ok: true, message: `验收单 ${acceptanceId} 已暂停，等待完全归属测量（复测 ${acceptance.retestTaskId ?? ''}）` }
  }

  const task = createRetestTask({
    acceptanceId: acceptance.id,
    chainId: acceptance.chainId,
    targetRelease: acceptance.baselineRelease,
    reason: '原请求暂停交付，等待一次资格与实际来源完全一致的旧发布浏览器测量',
  })

  commit((draft) => {
    const acc = draft.acceptances.find((item) => item.id === acceptanceId)
    if (!acc) return
    acc.deliveryPath = 'pause-await-attribution'
    acc.status = '已暂停'
    acc.retestTaskId = task.id
    acc.events.push({
      at: Date.now(),
      type: 'path-pause',
      text: `复核人选择路径二：原请求暂停交付，在取得一次完全归属的浏览器测量前不把混合观测计作旧发布达标；已发起旧发布干净复测 ${task.id}。`,
    })
  })
  return { ok: true, message: `原请求已暂停，等待完全归属测量；已发起旧发布复测 ${task.id}` }
}

export function confirmRolloutDecision(
  acceptanceId: string,
  decision: Extract<RolloutDecision, 'continue-old' | 'continue-candidate' | 'hold'>,
): ActionResult {
  const s = loadState()
  const acceptance = s.acceptances.find((acc) => acc.id === acceptanceId)
  if (!acceptance) return { ok: false, message: `没有找到验收单 ${acceptanceId}` }

  const decisionText: Record<string, string> = {
    'continue-old': '确认旧发布 v2.3.1 继续放量',
    'continue-candidate': '确认候选发布 v2.4.0 复测达标，继续放量',
    hold: '暂缓放量，保留核查与复测',
  }

  commit((draft) => {
    const acc = draft.acceptances.find((item) => item.id === acceptanceId)
    if (!acc) return
    acc.rolloutDecision = decision
    acc.status = '已决定'
    acc.events.push({ at: Date.now(), type: 'decision', text: `复核人放量决定：${decisionText[decision]}` })
  })
  return { ok: true, message: `验收单 ${acceptanceId} 已记录放量决定：${decisionText[decision]}` }
}

// ---------------------------------------------------------------------------
// 查询与结论
// ---------------------------------------------------------------------------

export function listMeasurementsByRelease(state: ForensicsState, releaseId: ReleaseId): ProfileMeasurement[] {
  return state.measurements
    .filter((m) => m.responseRelease === releaseId)
    .sort((a, b) => b.createdAt - a.createdAt)
}

export function getChain(state: ForensicsState, chainId: string) {
  const opens = state.opens.filter((open) => open.chainId === chainId).sort((a, b) => a.openedAt - b.openedAt)
  const switches = state.switches.filter((event) => event.chainId === chainId).sort((a, b) => a.at - b.at)
  const chainOpenIds = new Set(opens.map((open) => open.id))
  const measurements = state.measurements
    .filter((m) => m.chainId === chainId || chainOpenIds.has(m.openId))
    .sort((a, b) => a.createdAt - b.createdAt)
  const acceptance = state.acceptances.find((acc) => acc.chainId === chainId) ?? null
  const retests = state.retests.filter((task) => task.chainId === chainId).sort((a, b) => a.createdAt - b.createdAt)
  return { chainId, opens, switches, measurements, acceptance, retests }
}

export function latestMeasurementForOpen(state: ForensicsState, openId: string): ProfileMeasurement | null {
  const open = state.opens.find((item) => item.id === openId)
  if (!open || open.measurementIds.length === 0) return null
  const id = open.measurementIds[open.measurementIds.length - 1]
  return state.measurements.find((m) => m.id === id) ?? null
}

export interface RolloutSummary {
  acceptance: AcceptanceForm
  mixedMeasurements: ProfileMeasurement[]
  unverifiedMeasurements: ProfileMeasurement[]
  oldCleanPass: ProfileMeasurement | null
  candidateCleanPass: ProfileMeasurement | null
  linkedRetest: RetestTask | null
  canContinueOld: boolean
  canContinueCandidate: boolean
  headline: string
  statements: string[]
  immediateAnswer: string
}

function latestCleanPass(state: ForensicsState, releaseId: ReleaseId): ProfileMeasurement | null {
  const matches = state.measurements.filter(
    (m) => m.responseRelease === releaseId && m.verdict === 'fully-attributed' && m.thresholdPass,
  )
  return matches.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
}

/**
 * 统一生成验收单此刻的放量结论。两条交付路径都会明确回答
 「此时能不能继续放量」，并区分旧发布基线证据与候选复测结果。
 */
export function buildRolloutSummary(acceptance: AcceptanceForm, state: ForensicsState = getForensicsState()): RolloutSummary {
  const linked = acceptance.observationIds
    .map((id) => state.measurements.find((m) => m.id === id))
    .filter((m): m is ProfileMeasurement => !!m)
  const mixedMeasurements = linked.filter((m) => m.verdict === 'mixed-cross-release')
  const unverifiedMeasurements = linked.filter((m) => m.verdict === 'unverified')
  const oldCleanPass = latestCleanPass(state, acceptance.baselineRelease)
  const candidateCleanPass = latestCleanPass(state, acceptance.candidateRelease)
  const linkedRetest = acceptance.retestTaskId
    ? state.retests.find((task) => task.id === acceptance.retestTaskId) ?? null
    : null

  const statements: string[] = []
  const oldEvidenceText = oldCleanPass
    ? `旧发布 ${RELEASES[acceptance.baselineRelease].version} 存在完全归属且达标的浏览器测量 ${oldCleanPass.id}（实测 ${oldCleanPass.durationMs}ms ≤ ${oldCleanPass.thresholdMs}ms，响应头/分包标记/段签名一致）——标作「旧发布达标」的观察实际来自旧发布，该次真正浏览可以办理，旧发布当前可以继续放量。`
    : '尚未取得旧发布完全归属且达标的浏览器测量，旧发布放量证据不足。'
  statements.push(oldEvidenceText)

  if (candidateCleanPass) {
    statements.push(
      `候选发布 ${RELEASES[acceptance.candidateRelease].version} 已有完全归属达标测量 ${candidateCleanPass.id}（${candidateCleanPass.durationMs}ms ≤ ${candidateCleanPass.thresholdMs}ms），候选版本具备继续放量的测量条件。`,
    )
  } else {
    const seedCandidate = state.measurements.find(
      (m) => m.responseRelease === acceptance.candidateRelease && m.verdict === 'fully-attributed',
    )
    if (seedCandidate && !seedCandidate.thresholdPass) {
      statements.push(
        `候选发布 ${RELEASES[acceptance.candidateRelease].version} 早期完全归属测量 ${seedCandidate.id} 为 ${seedCandidate.durationMs}ms，超过 ${seedCandidate.thresholdMs}ms 阈值；混合响应本身归属候选但观测资格是旧发布，不能替代候选的单独复测，候选此刻不能继续放量。`,
      )
    } else {
      statements.push(
        `候选发布 ${RELEASES[acceptance.candidateRelease].version} 尚无可用于放量决定的完全归属达标测量；混合观测只能作切换诊断，候选此刻不能继续放量。`,
      )
    }
  }

  if (mixedMeasurements.length > 0) {
    const mixed = mixedMeasurements[0]
    statements.push(
      `本次混合观测 ${mixed.id}：原次查看资格=${releaseLabel(mixed.qualifiedRelease)}，实际剖面响应归属=${releaseLabel(mixed.responseRelease)}（加载 ${mixed.durationMs}ms），且响应等待窗口内发生过发布切换；它只能证明切换发生、不能证明任一发布达标。`,
    )
  }
  if (unverifiedMeasurements.length > 0) {
    statements.push(
      `存在 ${unverifiedMeasurements.length} 条原版未证实测量（如 ${unverifiedMeasurements[0].id}）；原打开与后续新的有效测量均已保留在核查链中，可在取得完全归属测量后继续办理。`,
    )
  }

  let headline: string
  let immediateAnswer: string

  if (acceptance.status === '已决定') {
    if (acceptance.rolloutDecision === 'continue-old') {
      headline = '验收单已决定：旧发布继续放量。'
      immediateAnswer = '可以继续放量：决定依据是实际归属旧发布且达标的完全归属测量。'
    } else if (acceptance.rolloutDecision === 'continue-candidate') {
      headline = '验收单已决定：候选版本复测达标，继续放量。'
      immediateAnswer = '可以继续放量：候选版本已有资格与实际来源完全一致的达标测量。'
    } else {
      headline = '验收单已决定：暂缓放量。'
      immediateAnswer = '暂不能继续放量：复核人决定保留核查与复测。'
    }
  } else if (acceptance.deliveryPath === 'diagnostic-retest') {
    const retestDone = linkedRetest?.status === 'completed' && linkedRetest.cleanAttribution && linkedRetest.thresholdPass
    if (retestDone && candidateCleanPass) {
      headline = '路径一已交付切换诊断，候选单独复测已取得完全归属达标测量，待复核人确认放量。'
      immediateAnswer =
        '此时：旧发布凭完全归属达标证据可以继续放量；候选 v2.4.0 的单独复测已达标，复核人确认后即可继续放量。混合观测始终只作切换诊断。'
    } else if (linkedRetest?.status === 'completed') {
      headline = '路径一已交付切换诊断；候选复测已完成但未取得达标/完全归属结果。'
      immediateAnswer = '此时：旧发布可以继续放量；候选 v2.4.0 仍不能继续放量，需重新安排复测。'
    } else {
      headline = '路径一：混合观测仅作切换诊断已交付，候选版本单独复测已发起。'
      immediateAnswer =
        '此时：不能用混合观测决定候选放量；旧发布有实际来自旧发布的达标测量，旧发布可以继续放量；候选 v2.4.0 须等待本次单独复测的完全归属测量。'
    }
  } else if (acceptance.deliveryPath === 'pause-await-attribution') {
    const retestDone = linkedRetest?.status === 'completed' && linkedRetest.cleanAttribution && linkedRetest.thresholdPass
    if (retestDone && oldCleanPass) {
      headline = '路径二：原请求暂停后已取得新的旧发布完全归属达标测量，验收单可交付。'
      immediateAnswer =
        '此时：原请求对应的旧发布观测已由一次完全归属的浏览器测量补齐，旧发布可以继续放量并交付验收；混合观测仍仅作切换诊断。'
    } else {
      headline = '路径二：原请求已暂停交付，等待一次完全归属的浏览器测量。'
      immediateAnswer =
        '此时：本次混合原请求不得交付为旧发布达标结论；但历史上标作「旧发布达标」的 PM-SEED-OLD-01 经核实实际来自旧发布且达标，旧发布基线可以继续放量；本次暂停的验收交付待新的干净测量后办理。'
    }
  } else if (acceptance.status === '待放量决定' && acceptance.readyDecision) {
    headline = '复测已取得完全归属达标测量，等待复核人作出放量决定。'
    immediateAnswer = `复测测量 ${acceptance.readyDecision.measurementId}（${acceptance.readyDecision.durationMs}ms）完全归属 ${releaseLabel(acceptance.readyDecision.releaseId)} 且达标，可以办理继续放量。`
  } else {
    headline = '验收单待复核：发现跨发布混合观测，需要选择交付路径。'
    immediateAnswer =
      '此时不能依据混合观测继续放量：旧发布另有经归属核实的达标测量可支持旧发布继续放量；候选版本须经单独复测或等待完全归属测量后再决定。'
  }

  return {
    acceptance,
    mixedMeasurements,
    unverifiedMeasurements,
    oldCleanPass,
    candidateCleanPass,
    linkedRetest,
    canContinueOld: !!oldCleanPass,
    canContinueCandidate: !!candidateCleanPass,
    headline,
    statements,
    immediateAnswer,
  }
}

/** 供图册面板使用的一句话归属结论。 */
export function shortAttributionText(measurement: ProfileMeasurement | null): string {
  if (!measurement) return '尚未加载剖面分包'
  if (measurement.verdict === 'fully-attributed') {
    return `完全归属：实际响应来自${releaseLabel(measurement.responseRelease)}，与观测资格一致；${measurement.thresholdPass ? '加载达标' : '加载未达标'}（${measurement.durationMs}ms）`
  }
  if (measurement.verdict === 'mixed-cross-release') {
    return `跨版混合：资格=${releaseLabel(measurement.qualifiedRelease)}，实际响应=${releaseLabel(measurement.responseRelease)}；仅可作切换诊断，不可办理达标`
  }
  return '原版未证实：响应缺少发布归属标记，需重新取得完全归属测量'
}

// ---------------------------------------------------------------------------
// 浏览器调试/自动化钩子：window.__CATALOG_FORENSICS__
// ---------------------------------------------------------------------------

export interface CatalogForensicsApi {
  storageKey: string
  getState: () => ForensicsState
  reset: () => ForensicsState
  ensureOpen: typeof ensureCatalogOpen
  recordSwitch: typeof recordSwitchEvent
  recordMeasurement: typeof recordProfileMeasurement
  attachDisplayEvidence: typeof attachDisplayEvidence
  createRetestTask: typeof createRetestTask
  completeRetestForMeasurement: typeof completeRetestForMeasurement
  deliverAsDiagnostic: typeof deliverAsSwitchDiagnostic
  pauseOriginal: typeof pauseOriginalUntilAttributed
  confirmRollout: typeof confirmRolloutDecision
  buildSummary: (id: string) => RolloutSummary | null
}

if (typeof window !== 'undefined') {
  const api: CatalogForensicsApi = {
    storageKey: FORENSICS_STORAGE_KEY,
    getState: getForensicsState,
    reset: resetForensics,
    ensureOpen: ensureCatalogOpen,
    recordSwitch: recordSwitchEvent,
    recordMeasurement: recordProfileMeasurement,
    attachDisplayEvidence,
    createRetestTask,
    completeRetestForMeasurement,
    deliverAsDiagnostic: deliverAsSwitchDiagnostic,
    pauseOriginal: pauseOriginalUntilAttributed,
    confirmRollout: confirmRolloutDecision,
    buildSummary: (id: string) => {
      const acc = getForensicsState().acceptances.find((item) => item.id === id)
      return acc ? buildRolloutSummary(acc) : null
    },
  }
  ;(window as unknown as { __CATALOG_FORENSICS__?: CatalogForensicsApi }).__CATALOG_FORENSICS__ = api

  // 跨标签页（如图册与复核页同时打开）存储变化时重置缓存并通知。
  window.addEventListener('storage', (event) => {
    if (event.key === FORENSICS_STORAGE_KEY) {
      state = null
      loadState()
      emitChange()
    }
  })
}

// 供潜在的外部调用复用对照函数。
export { compareAttribution, isReleaseId }
