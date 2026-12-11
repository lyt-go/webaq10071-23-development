/**
 * 剖面分包加载器：发起一次真实的 /profile.js 请求，采集响应头归属证据、
 * 分包体内的 PROFILE_RELEASE 标记与段签名，测量加载耗时，并把结果写入
 * 取证存储。图册页只有在用户点击「查看沿线剖面」时才会调用本加载器，
 * 首页浏览阶段不会产生任何剖面分包请求。
 */

import {
  RELEASES,
  compareAttribution,
  isReleaseId,
  type ReleaseId,
  type Segment,
} from './releases'
import {
  getForensicsState,
  recordProfileMeasurement,
  recordSwitchEvent,
  type ProfileMeasurement,
} from './forensics-store'

export interface ProfilePackageModule {
  PROFILE_RELEASE?: {
    id?: string
    version?: string
    name?: string
    role?: string
    segmentCount?: number
    thresholdMs?: number
  }
  SEGMENTS?: Array<[string, number, number] | Segment>
  renderProfile?: (container: HTMLElement) => void
}

export interface LoadProfileOptions {
  openId: string
  qualifiedRelease: ReleaseId
  /** 按次覆盖模拟服务端延迟（干净复测用短延迟）。 */
  simDelayMs?: number
  /** 诊断分支：请求无归属标记的分包，模拟原版未证实。 */
  unverified?: boolean
}

export interface LoadProfileResult {
  measurement: ProfileMeasurement
  packageModule: ProfilePackageModule | null
  responseHeaders: { releaseId: string | null; version: string | null }
}

function normalizeSegments(raw: ProfilePackageModule['SEGMENTS']): Segment[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      if (Array.isArray(item)) {
        return { name: String(item[0]), start: Number(item[1]), finish: Number(item[2]) }
      }
      return { name: String(item.name), start: Number(item.start), finish: Number(item.finish) }
    })
    .filter((segment) => Number.isFinite(segment.start) && Number.isFinite(segment.finish))
}

export async function loadProfilePackage(options: LoadProfileOptions): Promise<LoadProfileResult> {
  const release = RELEASES[options.qualifiedRelease]
  const requestStartedAt = Date.now()
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()

  const headers = new Headers()
  if (options.simDelayMs && options.simDelayMs > 0) {
    headers.set('X-Catalog-Sim-Delay', String(Math.round(options.simDelayMs)))
  }
  if (options.unverified) {
    headers.set('X-Catalog-Sim-Mode', 'unverified')
  }

  const response = await fetch(release.packageUrl, {
    method: 'GET',
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
  })

  const headerReleaseRaw = response.headers.get('x-catalog-release-id')
  const headerVersion = response.headers.get('x-catalog-version')
  const headerRelease: ReleaseId | null = isReleaseId(headerReleaseRaw) ? headerReleaseRaw : null

  const packageText = await response.text()
  const responseEndedAt = Date.now()

  // 以 Blob 模块方式执行收到的分包文本：既保留一次真实 HTTP 请求与响应头，
  // 又能读取分包自报的发布标记和渲染函数。
  let packageModule: ProfilePackageModule | null = null
  try {
    const blob = new Blob([packageText], { type: 'text/javascript;charset=utf-8' })
    const blobUrl = URL.createObjectURL(blob)
    try {
      packageModule = (await import(/* @vite-ignore */ blobUrl)) as ProfilePackageModule
    } finally {
      URL.revokeObjectURL(blobUrl)
    }
  } catch {
    packageModule = null
  }

  const durationMs = Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0))

  const marker = packageModule?.PROFILE_RELEASE ?? null
  const markerRelease: ReleaseId | null = isReleaseId(marker?.id) ? marker.id : null

  // 归属证据优先级：响应头（服务端供应归属） -> 分包体标记 -> 段签名匹配。
  let responseRelease: ReleaseId | null = headerRelease ?? markerRelease
  let attributionSource: ProfileMeasurement['attributionSource'] = 'none'
  if (headerRelease) {
    attributionSource = 'response-header'
  } else if (markerRelease) {
    attributionSource = 'module-marker'
  } else {
    const segments = normalizeSegments(packageModule?.SEGMENTS)
    const matched = Object.values(RELEASES).find((item) => {
      if (segments.length !== item.segments.length) return false
      return item.segments.every(
        (segment, index) =>
          segment.name === segments[index].name &&
          segment.start === segments[index].start &&
          segment.finish === segments[index].finish,
      )
    })
    if (matched) {
      responseRelease = matched.id
      attributionSource = 'segment-signature'
    }
  }

  const verdict = compareAttribution(options.qualifiedRelease, responseRelease)
  const thresholdMs = release.thresholdMs
  const thresholdPass = durationMs <= thresholdMs
  const complianceEligible = verdict === 'fully-attributed' && thresholdPass

  // 关联响应等待窗口内发生的发布切换事件。
  const state = getForensicsState()
  const open = state.opens.find((item) => item.id === options.openId)
  const windowStart = requestStartedAt
  const windowEnd = responseEndedAt
  const relatedSwitchIds = state.switches
    .filter(
      (event) =>
        event.openId === options.openId &&
        event.at >= windowStart - 50 &&
        event.at <= windowEnd + 50 &&
        event.toRelease !== options.qualifiedRelease,
    )
    .map((event) => event.id)
  const crossedSwitch = relatedSwitchIds.length > 0

  const resourceEntry =
    typeof performance !== 'undefined'
      ? performance.getEntriesByName(`${window.location.origin}${release.packageUrl}`).pop() as
          | PerformanceResourceTiming
          | undefined
      : undefined

  const responseSegments =
    normalizeSegments(packageModule?.SEGMENTS).length > 0
      ? normalizeSegments(packageModule?.SEGMENTS)
      : responseRelease
        ? RELEASES[responseRelease].segments.map((segment) => ({ ...segment }))
        : []

  const seqInOpen = (open?.measurementIds.length ?? 0) + 1

  const measurement = recordProfileMeasurement({
    chainId: open?.chainId ?? 'CHAIN-UNKNOWN',
    openId: options.openId,
    seqInOpen,
    requestedUrl: release.packageUrl,
    requestStartedAt: requestStartedAt,
    responseEndedAt,
    durationMs,
    resourceDurationMs: resourceEntry ? Math.round(resourceEntry.duration) : null,
    httpStatus: response.status,
    responseRelease,
    responseVersion: headerVersion ?? marker?.version ?? null,
    attributionSource,
    headerRelease,
    headerVersion,
    markerRelease,
    segmentCount: responseSegments.length,
    responseSegments,
    displayedSegmentCount: 0,
    displayedTexts: [],
    qualifiedRelease: options.qualifiedRelease,
    verdict,
    crossedSwitch,
    relatedSwitchIds,
    thresholdMs,
    thresholdPass,
    complianceEligible,
    genuineBrowse: complianceEligible,
  })

  return {
    measurement,
    packageModule,
    responseHeaders: { releaseId: headerRelease, version: headerVersion },
  }
}

/**
 * 切换模拟发布：通知模拟服务端改变当前供应（决定在途 / 后续 /profile.js
 * 响应的实际归属），同时在取证存储里留一条切换事件。
 */
export async function switchSupplyRelease(
  toRelease: ReleaseId,
  openId?: string | null,
  fromRelease?: ReleaseId | null,
): Promise<{ ok: boolean; eventId: string }> {
  let serverOk = false
  try {
    const response = await fetch('/__catalog-sim/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: RELEASES[toRelease].supplyKey, releaseId: toRelease, source: 'ui-button' }),
      cache: 'no-store',
    })
    serverOk = response.ok
  } catch {
    // 模拟插件不存在（例如纯静态托管）时，仍保留浏览器侧切换取证。
    serverOk = false
  }
  const event = recordSwitchEvent({
    openId: openId ?? null,
    fromRelease: fromRelease ?? null,
    toRelease: toRelease,
    source: 'ui-button',
  })
  return { ok: serverOk, eventId: event.id }
}

/** 页面初始化时把服务端供应静默同步到本打开的观测资格版本（不记切换事件）。 */
export async function syncServerSupply(releaseId: ReleaseId): Promise<boolean> {
  try {
    const response = await fetch(
      `/__catalog-sim/switch?to=${encodeURIComponent(RELEASES[releaseId].supplyKey)}`,
      {
        method: 'GET',
        cache: 'no-store',
      },
    )
    return response.ok
  } catch {
    return false
  }
}
