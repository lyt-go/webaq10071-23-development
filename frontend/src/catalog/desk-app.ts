/**
 * 生产图册（desk.html）页面逻辑：
 *  - 首次点击「查看沿线剖面」才发起 /profile.js 分包请求（首页浏览请求数为 0）；
 *  - 模拟台可在分包等待期间切换发布，服务端按切换后的供应兑现响应；
 *  - 对实际响应做发布归属取证并落盘，同时在图册页展示历史核对结果；
 *  - 支持 ?release= / ?retest= 进入干净复测，与工作台「发布复核」页闭环。
 */

import {
  ATTRIBUTION_LABEL,
  RELEASES,
  resolveReleaseId,
  renderQualifiedProfile,
  type ReleaseId,
} from './releases'
import {
  attachDisplayEvidence,
  buildRolloutSummary,
  completeRetestForMeasurement,
  createRetestTask,
  ensureCatalogOpen,
  getForensicsState,
  shortAttributionText,
  subscribeForensics,
  type CatalogOpen,
  type ProfileMeasurement,
} from './forensics-store'
import { loadProfilePackage, switchSupplyRelease, syncServerSupply } from './catalog-loader'

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function verdictClass(verdict: ProfileMeasurement['verdict'] | undefined): string {
  if (verdict === 'fully-attributed') return 'attr-badge attr-ok'
  if (verdict === 'mixed-cross-release') return 'attr-badge attr-mix'
  return 'attr-badge attr-unknown'
}

export async function mountCatalogDesk(): Promise<void> {
  const openButton = document.querySelector<HTMLButtonElement>('#open')!
  const profileContainer = document.querySelector<HTMLElement>('#profile')!
  const statusEl = document.querySelector<HTMLElement>('#profile-status')
  const loadingEl = document.querySelector<HTMLElement>('#profile-loading')
  const resultEl = document.querySelector<HTMLElement>('#profile-result')
  const bannerEl = document.querySelector<HTMLElement>('#attribution-banner')
  const switchButton = document.querySelector<HTMLButtonElement>('#switch-release')
  const releaseStateEl = document.querySelector<HTMLElement>('#release-state')
  const releaseSelect = document.querySelector<HTMLSelectElement>('#release-select')
  const unverifiedButton = document.querySelector<HTMLButtonElement>('#toggle-unverified')
  const panelEl = document.querySelector<HTMLElement>('#forensics-panel')!

  // 运行时保护：标记缺失时静默放弃挂载（页面结构由 desk.html 提供）。
  if (!openButton || !profileContainer || !panelEl) return

  const params = new URLSearchParams(window.location.search)
  const queryRelease = resolveReleaseId(params.get('release')) ?? resolveReleaseId(params.get('version'))
  let qualifiedRelease: ReleaseId = queryRelease ?? 'rel-old-v2-3-1'
  const retestTaskId = params.get('retest')
  const chainParam = params.get('chain')

  // 复测链接携带的任务以任务目标发布为准。
  let effectiveRetestId: string | null = retestTaskId
  if (retestTaskId) {
    const task = getForensicsState().retests.find((item) => item.id === retestTaskId)
    if (task) {
      // 任务目标优先于 URL release，保证复测的观测资格与任务一致。
      qualifiedRelease = task.targetRelease
    } else {
      effectiveRetestId = null
    }
  }

  const currentOpen: CatalogOpen = ensureCatalogOpen({
    qualifiedRelease,
    entrySource: effectiveRetestId ? 'retest' : queryRelease ? 'query' : 'catalog-home',
    chainId: chainParam,
    retestTaskId: effectiveRetestId,
    pageUrl: `${window.location.pathname}${window.location.search}`,
  })
  const currentOpenId = currentOpen.id

  // 页面打开时把模拟服务端供应静默对齐到本打开的观测资格（默认即旧发布），
  // 对齐完成前禁用点击，避免上一场景残留的服务端发布污染本次首次查看。
  const syncReady = syncServerSupply(qualifiedRelease).catch(() => false)

  let supplyRelease: ReleaseId = qualifiedRelease
  let loading = false
  let unverifiedNext = false

  function updateReleaseUi(): void {
    const release = RELEASES[supplyRelease]
    if (releaseStateEl) {
      releaseStateEl.textContent = `${release.name} ${release.version}`
      releaseStateEl.dataset.release = supplyRelease
    }
    if (releaseSelect) releaseSelect.value = supplyRelease
    if (switchButton) {
      const next = supplyRelease === 'rel-old-v2-3-1' ? RELEASES['rel-cand-v2-4-0'] : RELEASES['rel-old-v2-3-1']
      switchButton.textContent = `模拟切换发布 → ${next.name} ${next.version}`
      switchButton.dataset.target = next.id
    }
  }

  function setLoadingUi(isLoading: boolean): void {
    openButton.disabled = isLoading
    if (loadingEl) loadingEl.hidden = !isLoading
    if (statusEl) {
      statusEl.dataset.state = isLoading ? 'loading' : 'idle'
      statusEl.textContent = isLoading ? '剖面分包请求已发出，正在等待响应（可现在切换发布）…' : '尚未请求剖面分包（首页浏览阶段请求数为 0）'
    }
  }

  function showResult(measurement: ProfileMeasurement): void {
    const release = RELEASES[measurement.qualifiedRelease]
    const actual = measurement.responseRelease ? RELEASES[measurement.responseRelease] : null
    if (resultEl) {
      resultEl.hidden = false
      resultEl.innerHTML =
        `<span class="${verdictClass(measurement.verdict)}">${ATTRIBUTION_LABEL[measurement.verdict]}</span>` +
        `<span class="result-text">${escapeHtml(shortAttributionText(measurement))}</span>`
    }
    if (bannerEl) {
      bannerEl.hidden = false
      bannerEl.className = `attribution-banner banner-${measurement.verdict}`
      if (measurement.verdict === 'mixed-cross-release' && actual) {
        bannerEl.innerHTML =
          `<strong>发生混合观测：</strong>本页原次查看资格是${escapeHtml(release.name)} ${escapeHtml(release.version)}` +
          `（旧图册按原资格展示 ${measurement.displayedSegmentCount} 段），但本次 /profile.js 实际响应由` +
          `${escapeHtml(actual.name)} ${escapeHtml(actual.version)} 供应。该观测只能作为<strong>切换诊断</strong>交付，` +
          `请前往「发布复核」办理验收单与候选复测。`
      } else if (measurement.verdict === 'unverified') {
        bannerEl.innerHTML =
          '<strong>原版未证实：</strong>本次响应缺少发布归属标记，无法确认实际供应版本。原打开与本次测量已查回，可发起一次完全归属的干净复测。'
      } else {
        bannerEl.innerHTML =
          `<strong>归属一致：</strong>实际剖面响应来自${escapeHtml(actual?.name ?? release.name)} ` +
          `${escapeHtml(actual?.version ?? release.version)}，与原次查看资格一致，可作为该发布的浏览器测量办理。`
      }
    }
  }

  async function handleViewProfile(): Promise<void> {
    if (loading) return
    loading = true
    setLoadingUi(true)
    if (resultEl) resultEl.hidden = true
    if (bannerEl) bannerEl.hidden = true
    const useUnverified = unverifiedNext
    unverifiedNext = false
    if (unverifiedButton) {
      unverifiedButton.setAttribute('aria-pressed', 'false')
      unverifiedButton.textContent = '下一次响应模拟「无归属标记」'
      unverifiedButton.classList.remove('active')
    }

    try {
      // 复测链接进入时使用短延迟，保证干净测量快速、确定；常规首次查看使用
      // 模拟服务端默认的 ~1.8s 等待，留出切换发布的操作窗口。
      const simDelayMs = currentOpen.retestTaskId ? 260 : undefined
      const result = await loadProfilePackage({
        openId: currentOpenId,
        qualifiedRelease: qualifiedRelease,
        simDelayMs,
        unverified: useUnverified,
      })
      const measurement = result.measurement

      // 渲染策略：归属一致时使用分包自带渲染器（旧发布包渲染三段，与最初
      // 行为一致；候选干净复测渲染四段）。混合/未证实时，旧图册按原打开的
      // 观测资格渲染其剖面（因此旧页面仍显示三段）， mismatch 由取证条说明。
      const packageRenderer = result.packageModule?.renderProfile
      if (measurement.verdict === 'fully-attributed' && typeof packageRenderer === 'function') {
        packageRenderer(profileContainer)
      } else {
        renderQualifiedProfile(profileContainer, qualifiedRelease)
      }

      const texts = Array.from(profileContainer.querySelectorAll('li')).map((item) => item.textContent ?? '')
      attachDisplayEvidence(measurement.id, {
        displayedSegmentCount: texts.length,
        displayedTexts: texts,
      })

      if (currentOpen.retestTaskId) {
        completeRetestForMeasurement(currentOpen.retestTaskId, {
          id: measurement.id,
          verdict: measurement.verdict,
          thresholdPass: measurement.thresholdPass,
          durationMs: measurement.durationMs,
        })
      }

      showResult({ ...measurement, displayedSegmentCount: texts.length, displayedTexts: texts })
      if (statusEl) {
        statusEl.dataset.state = 'done'
        statusEl.textContent = `剖面分包加载完成：归属判定「${ATTRIBUTION_LABEL[measurement.verdict]}」，实际来源 ${
          measurement.responseRelease ? RELEASES[measurement.responseRelease].name : '未证实'
        }，取证已落盘。`
      }
    } catch (error) {
      if (statusEl) {
        statusEl.dataset.state = 'error'
        statusEl.textContent = `剖面分包加载失败：${error instanceof Error ? error.message : String(error)}`
      }
      if (bannerEl) {
        bannerEl.hidden = false
        bannerEl.className = 'attribution-banner banner-unverified'
        bannerEl.innerHTML = '<strong>加载失败：</strong>剖面分包请求未能完成，已保留本打开记录，可重试。'
      }
    } finally {
      loading = false
      openButton.disabled = false
      if (loadingEl) loadingEl.hidden = true
      renderPanel()
    }
  }

  async function handleSwitch(targetOverride?: ReleaseId): Promise<void> {
    const target =
      targetOverride ?? (supplyRelease === 'rel-old-v2-3-1' ? 'rel-cand-v2-4-0' : 'rel-old-v2-3-1')
    if (target === supplyRelease && !targetOverride) return
    await switchSupplyRelease(target, currentOpenId, supplyRelease)
    supplyRelease = target
    updateReleaseUi()
    renderPanel()
  }

  function renderPanel(): void {
    const state = getForensicsState()
    const open = state.opens.find((item) => item.id === currentOpenId) ?? currentOpen
    let latest = open.measurementIds.length
      ? state.measurements.find((m) => m.id === open.measurementIds[open.measurementIds.length - 1]) ?? null
      : null
    // 重新打开后的新打开还没有点击剖面时，头条卡片回显同一核查链上最近一次
    // 测量（即旧请求的实际加载来源），保证重开后在图册页也能直接核对。
    let latestFromOtherOpen = false
    if (!latest) {
      const chainOpenIds = new Set(
        state.opens.filter((item) => item.chainId === open.chainId).map((item) => item.id),
      )
      latest =
        state.measurements
          .filter((m) => m.chainId === open.chainId || chainOpenIds.has(m.openId))
          .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
      latestFromOtherOpen = !!latest && latest.openId !== currentOpenId
    }
    const acceptance = open.acceptanceId
      ? state.acceptances.find((acc) => acc.id === open.acceptanceId) ?? null
      : null
    const summary = acceptance ? buildRolloutSummary(acceptance, state) : null
    const history = [...state.opens].sort((a, b) => b.openedAt - a.openedAt).slice(0, 8)

    const historyRows = history
      .map((item) => {
        const measurement = item.measurementIds.length
          ? state.measurements.find((m) => m.id === item.measurementIds[item.measurementIds.length - 1]) ?? null
          : null
        const actual = measurement?.responseRelease ? RELEASES[measurement.responseRelease].name : '—'
        const verdict = measurement
          ? `<span class="${verdictClass(measurement.verdict)}">${ATTRIBUTION_LABEL[measurement.verdict]}</span>`
          : '<span class="attr-badge attr-idle">未请求</span>'
        const duration = measurement ? `${measurement.durationMs}ms` : '—'
        return `<tr data-testid="desk-open-row-${escapeHtml(item.id)}">
          <td class="mono">${escapeHtml(item.id)}${item.id === currentOpenId ? '（本次）' : ''}</td>
          <td>${escapeHtml(formatTime(item.openedAt))}</td>
          <td>${escapeHtml(RELEASES[item.qualifiedRelease].name)} ${escapeHtml(RELEASES[item.qualifiedRelease].version)}</td>
          <td>${escapeHtml(actual)}</td>
          <td>${verdict}</td>
          <td class="mono">${duration}</td>
        </tr>`
      })
      .join('')

    panelEl.innerHTML = `
      <div class="panel-card" data-testid="desk-current-open">
        <div class="panel-card-head">
          <h3>本次打开 · 发布归属核对</h3>
          <a class="btn-catalog small" data-testid="desk-goto-review" href="/release-review?open=${encodeURIComponent(currentOpenId)}">前往发布复核 →</a>
        </div>
        <dl class="desk-meta-grid">
          <div><dt>打开编号</dt><dd class="mono" data-testid="desk-open-id">${escapeHtml(currentOpen.id)}</dd></div>
          <div><dt>观测资格（原次查看采用）</dt><dd data-testid="desk-qualified-release">${escapeHtml(RELEASES[qualifiedRelease].name)} ${escapeHtml(RELEASES[qualifiedRelease].version)}</dd></div>
          <div><dt>剖面分包实际请求数</dt><dd class="mono" data-testid="desk-profile-request-count">${open.profileRequestCount}</dd></div>
          <div><dt>打开状态</dt><dd data-testid="desk-open-status">${escapeHtml(open.status)}</dd></div>
        </dl>
        <div class="desk-latest" data-testid="desk-attribution">${
          latestFromOtherOpen && latest
            ? `<span class="latest-from-history">来自历史打开 ${escapeHtml(latest.openId)}：</span>`
            : ''
        }${escapeHtml(shortAttributionText(latest))}</div>
        ${
          acceptance
            ? `<div class="desk-acceptance">
                 <span class="acc-chip" data-testid="desk-acceptance-id">验收单 ${escapeHtml(acceptance.id)} · ${escapeHtml(acceptance.status)}</span>
                 <span class="desk-acceptance-answer" data-testid="desk-rollout-answer">${escapeHtml(summary?.immediateAnswer ?? '')}</span>
                 <a class="link-catalog" href="/release-review?acceptance=${encodeURIComponent(acceptance.id)}">在发布复核办理两条交付路径与放量决定</a>
               </div>`
            : '<div class="desk-acceptance"><span class="acc-chip">未关联验收单</span></div>'
        }
        <div class="panel-actions">
          <button class="btn-catalog ghost" type="button" data-testid="desk-clean-retest">按当前资格发起干净复测并重新打开</button>
          <a class="btn-catalog ghost" href="/release-review">打开发布复核页</a>
        </div>
      </div>
      <div class="panel-card">
        <div class="panel-card-head"><h3>重新打开后仍可查回 · 历史打开与实际加载来源</h3></div>
        <div class="table-scroll-catalog">
          <table class="catalog-table" data-testid="desk-open-history">
            <thead><tr><th>打开编号</th><th>打开时间</th><th>观测资格</th><th>实际响应来源</th><th>归属对照</th><th>剖面加载</th></tr></thead>
            <tbody>${historyRows || '<tr><td colspan="6">暂无历史打开</td></tr>'}</tbody>
          </table>
        </div>
        <p class="panel-note">取证记录保存在本机浏览器 localStorage（键 ${escapeHtml('catalog-release:forensics:v1')}），刷新或重开图册、打开发布复核页都会读取同一份核查链。</p>
      </div>
    `
  }

  // 面板内「干净复测」按钮是 innerHTML 重建的，用事件委托处理。
  panelEl.addEventListener('click', (event) => {
    const target = event.target as HTMLElement
    const button = target.closest<HTMLButtonElement>('[data-testid="desk-clean-retest"]')
    if (!button) return
    const task = createRetestTask({
      acceptanceId: currentOpen.acceptanceId,
      chainId: currentOpen.chainId,
      targetRelease: qualifiedRelease,
      reason: `图册页发起：按 ${RELEASES[qualifiedRelease].version} 观测资格执行一次完全归属干净复测`,
    })
    window.location.href = `/desk.html?retest=${encodeURIComponent(task.id)}&release=${encodeURIComponent(qualifiedRelease)}`
  })

  openButton.addEventListener('click', () => void handleViewProfile())
  switchButton?.addEventListener('click', () => void handleSwitch())
  releaseSelect?.addEventListener('change', () => {
    const target = resolveReleaseId(releaseSelect.value)
    if (target) void handleSwitch(target)
  })
  unverifiedButton?.addEventListener('click', () => {
    unverifiedNext = !unverifiedNext
    unverifiedButton.setAttribute('aria-pressed', String(unverifiedNext))
    unverifiedButton.classList.toggle('active', unverifiedNext)
    unverifiedButton.textContent = unverifiedNext ? '已选：下一次响应模拟「无归属标记」（点击取消）' : '下一次响应模拟「无归属标记」'
  })

  subscribeForensics(() => renderPanel())
  updateReleaseUi()
  if (statusEl) {
    statusEl.dataset.state = 'idle'
    statusEl.textContent = '尚未请求剖面分包（首页浏览阶段请求数为 0）'
  }
  renderPanel()
  await syncReady
  openButton.disabled = false
}
