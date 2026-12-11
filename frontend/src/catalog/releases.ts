/**
 * 生产图册「剖面分包」发布归属领域定义。
 *
 * 图册页（desk.html）与工作台「发布复核」页（ReleaseReviewView）共用这里的
 * 发布清单、观测资格对照与达标口径，保证两端对同一次响应的归属判定一致。
 */

export type ReleaseId = 'rel-old-v2-3-1' | 'rel-cand-v2-4-0'
export type SupplyKey = 'old' | 'candidate'

export interface Segment {
  name: string
  start: number
  finish: number
}

export interface CatalogRelease {
  id: ReleaseId
  supplyKey: SupplyKey
  version: string
  /** 短名，例如「旧发布」「候选发布」 */
  name: string
  role: 'baseline' | 'candidate'
  /** 剖面分包的实际请求 URL（切换模拟下两个发布共用同一在途 URL） */
  packageUrl: string
  /** 模拟服务端按当前供应读取的分包文件 */
  packageFile: string
  /** 该发布分包携带的剖面段（段签名是归属证据之一） */
  segments: Segment[]
  /** 剖面分包加载验收阈值（毫秒） */
  thresholdMs: number
  rolloutNote: string
}

/** 剖面分包加载达标阈值：1500ms（与验收单口径一致）。 */
export const PROFILE_LOAD_THRESHOLD_MS = 1500

/** 旧发布 v2.3.1：北岭步道三段，文本必须与最初的 profile.js 完全一致。 */
export const OLD_SEGMENTS: Segment[] = [
  { name: '北坡', start: 116, finish: 238 },
  { name: '山脊', start: 238, finish: 351 },
  { name: '东谷', start: 351, finish: 127 },
]

/** 候选发布 v2.4.0：扩展为四段，新增「西垭口」。 */
export const CANDIDATE_SEGMENTS: Segment[] = [
  { name: '北坡', start: 116, finish: 238 },
  { name: '山脊', start: 238, finish: 351 },
  { name: '东谷', start: 351, finish: 430 },
  { name: '西垭口', start: 430, finish: 612 },
]

export const RELEASES: Record<ReleaseId, CatalogRelease> = {
  'rel-old-v2-3-1': {
    id: 'rel-old-v2-3-1',
    supplyKey: 'old',
    version: 'v2.3.1',
    name: '旧发布',
    role: 'baseline',
    packageUrl: '/profile.js',
    packageFile: 'profile.js',
    segments: OLD_SEGMENTS,
    thresholdMs: PROFILE_LOAD_THRESHOLD_MS,
    rolloutNote: '当前生产全量版本，北岭步道三段观察路线',
  },
  'rel-cand-v2-4-0': {
    id: 'rel-cand-v2-4-0',
    supplyKey: 'candidate',
    version: 'v2.4.0',
    name: '候选发布',
    role: 'candidate',
    packageUrl: '/profile.js',
    packageFile: 'profile-candidate.js',
    segments: CANDIDATE_SEGMENTS,
    thresholdMs: PROFILE_LOAD_THRESHOLD_MS,
    rolloutNote: '放量候选版本，剖面扩展为四段（新增西垭口）',
  },
}

export const RELEASE_LIST: CatalogRelease[] = Object.values(RELEASES)

export const DEFAULT_RELEASE_ID: ReleaseId = 'rel-old-v2-3-1'

export function isReleaseId(value: string | null | undefined): value is ReleaseId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RELEASES, value)
}

export function releaseByVersion(version: string | null | undefined): CatalogRelease | undefined {
  if (!version) return undefined
  const normalized = version.trim().replace(/^v/i, '')
  return RELEASE_LIST.find((item) => item.version.replace(/^v/i, '') === normalized)
}

/** 允许 URL 参数传发布 id、版本号（v2.4.0）或中文短名。 */
export function resolveReleaseId(input: string | null | undefined): ReleaseId | null {
  if (!input) return null
  const trimmed = input.trim()
  if (isReleaseId(trimmed)) return trimmed
  const byVersion = releaseByVersion(trimmed)
  if (byVersion) return byVersion.id
  const byName = RELEASE_LIST.find((item) => trimmed.includes(item.name) || item.version === trimmed)
  return byName?.id ?? null
}

export function releaseLabel(id: ReleaseId | null | undefined): string {
  if (!id) return '归属未证实'
  const release = RELEASES[id]
  return `${release.name} ${release.version}`
}

/**
 * 归属对照结论：
 * - fully-attributed：实际响应发布与原次查看采用的观测资格一致；
 * - mixed-cross-release：同一次打开在等待期间切换发布，实际响应来自另一个发布；
 * - unverified：响应缺少可核对的发布证据，原版无法证实。
 */
export type AttributionVerdict = 'fully-attributed' | 'mixed-cross-release' | 'unverified'

export function compareAttribution(
  qualifiedRelease: ReleaseId | null | undefined,
  actualRelease: ReleaseId | null | undefined,
): AttributionVerdict {
  if (!qualifiedRelease || !actualRelease) return 'unverified'
  return qualifiedRelease === actualRelease ? 'fully-attributed' : 'mixed-cross-release'
}

export const ATTRIBUTION_LABEL: Record<AttributionVerdict, string> = {
  'fully-attributed': '完全归属',
  'mixed-cross-release': '跨版混合',
  unverified: '原版未证实',
}

export const ATTRIBUTION_HINT: Record<AttributionVerdict, string> = {
  'fully-attributed': '观测资格与实际响应来源一致，可作为该发布的浏览器测量办理。',
  'mixed-cross-release': '观测资格与实际响应来源不一致，只能作为切换诊断交付，不能充当任一发布的达标证据。',
  unverified: '响应缺少发布归属证据，需重新取得完全归属的浏览器测量后再办理。',
}

export function segmentSignature(segments: Segment[]): string {
  return segments.map((segment) => `${segment.name}:${segment.start}-${segment.finish}`).join('|')
}

export function formatSegmentText(segment: Segment): string {
  return `${segment.name}：${segment.start} 至 ${segment.finish} 米`
}

/** 用某发布的段表渲染图册剖面列表（与 profile.js 的渲染结构一致）。 */
export function renderQualifiedProfile(container: HTMLElement, releaseId: ReleaseId): void {
  const list = document.createElement('ol')
  for (const segment of RELEASES[releaseId].segments) {
    const row = document.createElement('li')
    row.textContent = formatSegmentText(segment)
    list.append(row)
  }
  container.replaceChildren(list)
}
