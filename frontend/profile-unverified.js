// 诊断用分包：响应正常返回，但不携带任何发布归属标记，也没有版本号。
// 用于复现「原版未证实」的取证分支：浏览器仍能保留原打开与本次测量，
// 但不能把该响应判定为任一发布的完全归属观测。
export function renderProfile(container) {
  const note = document.createElement('p')
  note.className = 'unverified-package-note'
  note.textContent = '剖面分包已返回，但未携带发布归属标记，实际供应版本无法证实。'
  container.replaceChildren(note)
}
