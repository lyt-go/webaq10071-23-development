// 旧发布 v2.3.1 供应的「沿线剖面」分包（生产图册第一次查看时加载）。
// PROFILE_RELEASE 是分包体内的发布归属标记，与响应头 X-Catalog-Release-Id
// 一起构成实际响应发布归属的双重取证。
export const PROFILE_RELEASE = {
  id: 'rel-old-v2-3-1',
  version: 'v2.3.1',
  name: '旧发布',
  role: 'baseline',
  package: 'profile.js',
  segmentCount: 3,
  thresholdMs: 1500,
}

// 北岭步道 · 三段观察路线（数值与旧图册页面保持一致）
export const SEGMENTS = [['北坡', 116, 238], ['山脊', 238, 351], ['东谷', 351, 127]]

export function renderProfile(container) {
  const list = document.createElement('ol')
  for (const [name, start, finish] of SEGMENTS) {
    const row = document.createElement('li')
    row.textContent = `${name}：${start} 至 ${finish} 米`
    list.append(row)
  }
  container.replaceChildren(list)
}
