// 候选发布 v2.4.0 供应的「沿线剖面」分包。
// 候选版本把观察路线从三段扩展为四段（新增「西垭口」），
// 段签名与旧发布明显不同，可用于识别在途请求实际收到的供应版本。
export const PROFILE_RELEASE = {
  id: 'rel-cand-v2-4-0',
  version: 'v2.4.0',
  name: '候选发布',
  role: 'candidate',
  package: 'profile-candidate.js',
  segmentCount: 4,
  thresholdMs: 1500,
}

export const SEGMENTS = [
  ['北坡', 116, 238],
  ['山脊', 238, 351],
  ['东谷', 351, 430],
  ['西垭口', 430, 612],
]

export function renderProfile(container) {
  const list = document.createElement('ol')
  for (const [name, start, finish] of SEGMENTS) {
    const row = document.createElement('li')
    row.textContent = `${name}：${start} 至 ${finish} 米`
    list.append(row)
  }
  container.replaceChildren(list)
}
