<template>
  <section class="page release-review-page" data-module="release-review" data-testid="release-review-page">
    <header class="page-head">
      <div>
        <h2>发布复核 · 剖面归属取证</h2>
        <p class="page-desc">
          对生产图册「查看沿线剖面」的实际分包响应做发布归属取证：用加载序列的发布对照核对原次查看采用的观测资格，
          按发布查询剖面加载测量，并办理决定是否继续放量的验收单与单独复测。
        </p>
      </div>
      <div class="page-actions">
        <a class="btn" href="/desk.html" data-testid="open-catalog">打开生产图册</a>
        <button class="btn" data-testid="refresh-forensics" type="button" @click="refresh">刷新核对</button>
        <button class="btn" data-testid="export-forensics" type="button" @click="exportJson">导出取证JSON</button>
        <button class="btn" data-testid="reset-forensics" type="button" @click="resetData">重置取证数据</button>
      </div>
    </header>

    <p v-if="actionMessage" class="forensics-toast" data-testid="action-message">{{ actionMessage }}</p>

    <div class="stat-row" data-testid="review-stats">
      <article class="stat-card">
        <span class="stat-label">图册打开次数</span>
        <strong class="stat-value">{{ state.opens.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">剖面加载测量</span>
        <strong class="stat-value">{{ state.measurements.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">完全归属</span>
        <strong class="stat-value pass-text">{{ verdictCount('fully-attributed') }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">跨版混合</span>
        <strong class="stat-value mix-text">{{ verdictCount('mixed-cross-release') }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">原版未证实</span>
        <strong class="stat-value unknown-text">{{ verdictCount('unverified') }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">可办理的真正浏览</span>
        <strong class="stat-value pass-text">{{ genuineCount }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">验收单</span>
        <strong class="stat-value">{{ state.acceptances.length }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">复测任务</span>
        <strong class="stat-value">{{ state.retests.length }}</strong>
      </article>
    </div>

    <!-- ===================== 验收单与两条交付路径 ===================== -->
    <section class="review-section" data-testid="acceptance-section">
      <h3 class="section-title">放量验收单 · 交付路径与此时能否继续放量</h3>
      <div class="acceptance-list">
        <article
          v-for="item in acceptanceCards"
          :key="item.acc.id"
          class="acceptance-card"
          :class="`acc-status-${item.acc.status}`"
          :data-testid="`acceptance-card-${item.acc.id}`"
        >
          <header class="acceptance-head">
            <div>
              <span class="acceptance-id mono">{{ item.acc.id }}</span>
              <h4>{{ item.acc.title }}</h4>
            </div>
            <div class="acceptance-tags">
              <span :class="statusTagClass(item.acc.status)" data-testid="acceptance-status">{{ item.acc.status }}</span>
              <span :class="decisionTagClass(item.acc.rolloutDecision)" data-testid="rollout-decision">
                {{ decisionLabel(item.acc.rolloutDecision) }}
              </span>
            </div>
          </header>

          <dl class="acceptance-meta">
            <div><dt>复核人</dt><dd>{{ item.acc.requestedBy }}</dd></div>
            <div><dt>发起时间</dt><dd>{{ formatTime(item.acc.requestedAt) }}</dd></div>
            <div><dt>基线发布</dt><dd>{{ releaseName(item.acc.baselineRelease) }}</dd></div>
            <div><dt>候选发布</dt><dd>{{ releaseName(item.acc.candidateRelease) }}</dd></div>
            <div><dt>关联原打开</dt><dd class="mono">{{ item.acc.openId ?? '待图册场景写入' }}</dd></div>
            <div><dt>交付路径</dt><dd>{{ pathLabel(item.acc.deliveryPath) }}</dd></div>
          </dl>
          <p class="acceptance-purpose">{{ item.acc.purpose }}</p>

          <div class="rollout-conclusion" :data-testid="`rollout-conclusion-${item.acc.id}`">
            <p class="conclusion-headline">■ {{ item.summary.headline }}</p>
            <ul class="conclusion-lines">
              <li v-for="(line, index) in item.summary.statements" :key="index">{{ line }}</li>
            </ul>
            <p class="conclusion-answer" data-testid="rollout-answer">此刻结论：{{ item.summary.immediateAnswer }}</p>
          </div>

          <div v-if="item.acc.observationIds.length" class="linked-observations">
            <span class="linked-label">本单实测：</span>
            <button
              v-for="mid in item.acc.observationIds"
              :key="mid"
              class="link observation-link"
              type="button"
              :data-testid="`goto-measurement-${mid}`"
              @click="focusMeasurement(mid)"
            >
              {{ mid }} · {{ verdictLabel(measurementById(mid)?.verdict) }} · {{ measurementById(mid)?.durationMs }}ms
            </button>
          </div>

          <!-- 待复核：两条交付路径 -->
          <div v-if="item.acc.status === '待复核' && item.acc.deliveryPath === 'none'" class="path-actions">
            <button
              class="btn path-btn path-a"
              type="button"
              :data-testid="`path-diagnostic-${item.acc.id}`"
              @click="chooseDiagnostic(item.acc.id)"
            >
              路径一：将混合观测仅作为切换诊断交付，用它发起候选版本的单独复测
            </button>
            <button
              class="btn path-btn path-b"
              type="button"
              :data-testid="`path-pause-${item.acc.id}`"
              @click="choosePause(item.acc.id)"
            >
              路径二：让原请求暂停，直到有一次完全归属的浏览器测量再交付
            </button>
          </div>

          <!-- 已选择路径：展示复测任务与图册入口 -->
          <div v-if="item.linkedRetest" class="retest-inline" :data-testid="`retest-card-${item.linkedRetest.id}`">
            <div class="retest-inline-head">
              <span class="retest-id mono">{{ item.linkedRetest.id }}</span>
              <span :class="retestStatusClass(item.linkedRetest.status)">{{ retestStatusLabel(item.linkedRetest.status) }}</span>
              <span>目标：{{ releaseName(item.linkedRetest.targetRelease) }}</span>
              <span v-if="item.linkedRetest.measurementId" class="mono">测量 {{ item.linkedRetest.measurementId }}</span>
            </div>
            <p class="retest-reason">{{ item.linkedRetest.reason }}</p>
            <div class="retest-inline-actions">
              <a
                class="btn primary"
                :href="retestUrl(item.linkedRetest)"
                :data-testid="`goto-retest-${item.linkedRetest.id}`"
              >
                前往图册执行{{ releaseShort(item.linkedRetest.targetRelease) }}干净复测
              </a>
              <button
                v-if="item.acc.status === '待放量决定' && item.acc.readyDecision"
                class="btn primary"
                type="button"
                :data-testid="`approve-rollout-${item.acc.id}`"
                @click="decide(item.acc.id, 'continue-candidate')"
              >
                确认继续放量（{{ releaseShort(item.acc.readyDecision.releaseId) }}复测达标）
              </button>
              <button
                v-if="item.acc.status === '待放量决定'"
                class="btn"
                type="button"
                :data-testid="`hold-rollout-${item.acc.id}`"
                @click="decide(item.acc.id, 'hold')"
              >
                暂缓放量
              </button>
            </div>
          </div>

          <!-- 路径二完成旧发布干净测量后，可按旧发布证据放行 -->
          <div
            v-if="item.acc.deliveryPath === 'pause-await-attribution' && item.acc.status === '待放量决定'"
            class="path-decisions"
          >
            <button
              class="btn primary"
              type="button"
              :data-testid="`approve-old-${item.acc.id}`"
              @click="decide(item.acc.id, 'continue-old')"
            >
              交付验收单：确认旧发布继续放量
            </button>
            <button class="btn" type="button" @click="decide(item.acc.id, 'hold')">继续暂停</button>
          </div>

          <div v-if="item.acc.events.length" class="acceptance-events">
            <details>
              <summary>验收单流转记录（{{ item.acc.events.length }}）</summary>
              <ol>
                <li v-for="(event, index) in item.acc.events" :key="index">
                  <time>{{ formatTime(event.at) }}</time>
                  <span>{{ event.text }}</span>
                </li>
              </ol>
            </details>
          </div>
        </article>
      </div>
    </section>

    <!-- ===================== 加载序列 · 发布对照（原次查看资格） ===================== -->
    <section class="review-section" data-testid="chain-section">
      <h3 class="section-title">加载序列的发布对照 · 原次查看采用的观测资格</h3>
      <p class="section-hint">
        逐次打开图册，对照「打开时采用的观测资格发布」与「实际剖面响应归属」；点击任意打开可展开同核查链的切换与测量序列。
      </p>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>打开编号</th>
              <th>打开时间</th>
              <th>入口</th>
              <th>观测资格发布</th>
              <th>实际响应来源</th>
              <th>发布对照</th>
              <th>剖面加载</th>
              <th>阈值判定</th>
              <th>真正浏览可办理</th>
              <th>切换</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="open in sortedOpens"
              :key="open.id"
              :data-testid="`open-row-${open.id}`"
              :class="{ selected: selectedOpenId === open.id }"
              class="clickable-row"
              @click="selectOpen(open.id)"
            >
              <td class="mono">{{ open.id }}</td>
              <td>{{ formatTime(open.openedAt) }}</td>
              <td>{{ entryLabel(open.entrySource) }}</td>
              <td>{{ releaseName(open.qualifiedRelease) }}</td>
              <td>{{ latestActual(open.id)?.responseRelease ? releaseName(latestActual(open.id)!.responseRelease) : '—' }}</td>
              <td><span :class="verdictTagClass(latestVerdict(open.id))">{{ verdictLabel(latestVerdict(open.id)) }}</span></td>
              <td class="mono">{{ latestActual(open.id) ? `${latestActual(open.id)!.durationMs}ms` : '—' }}</td>
              <td>{{ thresholdText(open.id) }}</td>
              <td>
                <span v-if="latestActual(open.id)?.genuineBrowse" class="pass-tag">可办理</span>
                <span v-else-if="latestActual(open.id)" class="warn-tag">不可作达标依据</span>
                <span v-else>—</span>
              </td>
              <td>{{ open.switchEventIds.length }} 次</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="selectedChain" class="chain-detail" :data-testid="`open-detail-${selectedOpenId}`">
        <h4>核查链 {{ selectedChain.chainId }} · 加载序列与发布对照</h4>
        <ol class="chain-timeline">
          <li v-for="(node, index) in chainNodes" :key="index" :class="`chain-node-${node.kind}`">
            <span class="chain-time">{{ formatTime(node.at) }}</span>
            <span class="chain-dot"></span>
            <div class="chain-body">
              <strong>{{ node.title }}</strong>
              <p>{{ node.detail }}</p>
            </div>
          </li>
        </ol>
      </div>
    </section>

    <!-- ===================== 具体发布的剖面加载测量 ===================== -->
    <section class="review-section" data-testid="measurements-section">
      <h3 class="section-title">具体发布的剖面加载测量</h3>
      <div class="filter-bar review-filter">
        <label class="filter-item">
          <span>发布版本</span>
          <select v-model="releaseFilter" data-testid="measurement-release-filter">
            <option value="all">全部发布</option>
            <option v-for="release in RELEASE_LIST" :key="release.id" :value="release.id">
              {{ release.name }} {{ release.version }}（{{ release.segments.length }}段）
            </option>
          </select>
        </label>
        <label class="filter-item">
          <span>归属对照</span>
          <select v-model="verdictFilter" data-testid="measurement-verdict-filter">
            <option value="all">全部判定</option>
            <option value="fully-attributed">完全归属</option>
            <option value="mixed-cross-release">跨版混合</option>
            <option value="unverified">原版未证实</option>
          </select>
        </label>
        <button class="btn ghost" type="button" data-testid="measurement-filter-reset" @click="releaseFilter = 'all'; verdictFilter = 'all'">
          清除筛选
        </button>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>测量编号</th>
              <th>所属打开</th>
              <th>请求URL</th>
              <th>观测资格</th>
              <th>实际归属发布</th>
              <th>归属证据</th>
              <th>对照判定</th>
              <th>加载耗时</th>
              <th>阈值</th>
              <th>达标</th>
              <th>渲染段数</th>
              <th>切换</th>
              <th>采集时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="measurement in filteredMeasurements" :key="measurement.id" :data-testid="`measurement-row-${measurement.id}`">
              <td class="mono">{{ measurement.id }}</td>
              <td class="mono">{{ measurement.openId }}</td>
              <td class="mono">{{ measurement.requestedUrl }}</td>
              <td>{{ releaseShort(measurement.qualifiedRelease) }}</td>
              <td>{{ measurement.responseRelease ? releaseName(measurement.responseRelease) : '未证实' }}</td>
              <td>{{ evidenceLabel(measurement.attributionSource) }}</td>
              <td><span :class="verdictTagClass(measurement.verdict)">{{ verdictLabel(measurement.verdict) }}</span></td>
              <td class="mono">{{ measurement.durationMs }}ms</td>
              <td class="mono">{{ measurement.thresholdMs }}ms</td>
              <td>
                <span v-if="measurement.verdict === 'fully-attributed' && measurement.thresholdPass" class="pass-tag">达标</span>
                <span v-else-if="measurement.verdict === 'fully-attributed'" class="fail-tag">未达标</span>
                <span v-else class="warn-tag">不参与达标判定</span>
              </td>
              <td>{{ measurement.displayedSegmentCount || measurement.segmentCount }}</td>
              <td>{{ measurement.crossedSwitch ? '是' : '否' }}</td>
              <td>{{ formatTime(measurement.createdAt) }}</td>
            </tr>
            <tr v-if="!filteredMeasurements.length">
              <td colspan="13" class="empty-state">当前筛选下没有剖面加载测量</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- ===================== 复测任务 ===================== -->
    <section class="review-section" data-testid="retest-section">
      <h3 class="section-title">候选 / 基线版本单独复测</h3>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>复测编号</th>
              <th>关联验收单</th>
              <th>核查链</th>
              <th>目标发布</th>
              <th>原因</th>
              <th>状态</th>
              <th>结果测量</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="task in sortedRetests" :key="task.id" :data-testid="`retest-row-${task.id}`">
              <td class="mono">{{ task.id }}</td>
              <td class="mono">{{ task.acceptanceId ?? '—' }}</td>
              <td class="mono">{{ task.chainId }}</td>
              <td>{{ releaseName(task.targetRelease) }}</td>
              <td class="retest-reason-cell">{{ task.reason }}</td>
              <td><span :class="retestStatusClass(task.status)">{{ retestStatusLabel(task.status) }}</span></td>
              <td class="mono">{{ task.measurementId ?? '—' }}</td>
              <td>
                <a class="link" :href="retestUrl(task)" :data-testid="`retest-link-${task.id}`">前往图册复测</a>
              </td>
            </tr>
            <tr v-if="!sortedRetests.length">
              <td colspan="8" class="empty-state">
                尚未发起复测：在上方验收单选择「路径一（候选单独复测）」或「路径二（旧发布完全归属等待）」后会在此登记。
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <footer class="page-foot">
      <span>
        取证记录持久化在浏览器 localStorage（{{ storageKey }}），图册页与本页共享；重新打开图册后两侧均可核对旧请求实际加载来源及能否继续复测。
      </span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import {
  ATTRIBUTION_LABEL,
  RELEASE_LIST,
  RELEASES,
  type AttributionVerdict,
  type ReleaseId,
} from '@/catalog/releases'
import {
  buildRolloutSummary,
  confirmRolloutDecision,
  deliverAsSwitchDiagnostic,
  pauseOriginalUntilAttributed,
  resetForensics,
  subscribeForensics,
  FORENSICS_STORAGE_KEY,
  getForensicsState,
  type AcceptanceForm,
  type ForensicsState,
  type ProfileMeasurement,
  type RetestTask,
  type RolloutDecision,
} from '@/catalog/forensics-store'

const route = useRoute()
const storageKey = FORENSICS_STORAGE_KEY

function snapshot(): ForensicsState {
  return JSON.parse(JSON.stringify(getForensicsState())) as ForensicsState
}

const state = ref<ForensicsState>(snapshot())
const actionMessage = ref('')
const releaseFilter = ref<'all' | ReleaseId>('all')
const verdictFilter = ref<'all' | AttributionVerdict>('all')
const selectedOpenId = ref<string | null>(typeof route.query.open === 'string' ? route.query.open : null)

let unsubscribe: (() => void) | null = null
function onStorage(event: StorageEvent) {
  if (event.key === FORENSICS_STORAGE_KEY) refresh()
}

function refresh() {
  state.value = snapshot()
}

onMounted(() => {
  unsubscribe = subscribeForensics(() => refresh())
  window.addEventListener('storage', onStorage)
  // 从图册面板的「前往发布复核」深链进入时，定位到对应验收单或核查链详情。
  void nextTick(() => {
    const acceptanceId = typeof route.query.acceptance === 'string' ? route.query.acceptance : null
    if (acceptanceId) {
      const selector = `[data-testid="acceptance-card-${window.CSS?.escape ? window.CSS.escape(acceptanceId) : acceptanceId}"]`
      document.querySelector(selector)?.scrollIntoView({ block: 'start' })
    } else if (selectedOpenId.value) {
      document
        .querySelector(`[data-testid="open-detail-${selectedOpenId.value}"]`)
        ?.scrollIntoView({ block: 'start' })
    }
  })
})
onUnmounted(() => {
  unsubscribe?.()
  window.removeEventListener('storage', onStorage)
})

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

function releaseName(id: ReleaseId | null | undefined): string {
  return id ? `${RELEASES[id].name} ${RELEASES[id].version}` : '归属未证实'
}
function releaseShort(id: ReleaseId | null | undefined): string {
  return id ? RELEASES[id].version : '未证实'
}
function verdictLabel(verdict: AttributionVerdict | undefined): string {
  return verdict ? ATTRIBUTION_LABEL[verdict] : '未请求'
}
function verdictTagClass(verdict: AttributionVerdict | undefined): string {
  if (verdict === 'fully-attributed') return 'pass-tag'
  if (verdict === 'mixed-cross-release') return 'fail-tag'
  if (verdict === 'unverified') return 'warn-tag'
  return 'warn-tag'
}
function statusTagClass(status: AcceptanceForm['status']): string {
  if (status === '已决定') return 'pass-tag'
  if (status === '待放量决定') return 'pass-tag'
  if (status === '诊断已交付') return 'warn-tag'
  if (status === '已暂停') return 'warn-tag'
  return 'fail-tag'
}
function decisionLabel(decision: RolloutDecision): string {
  const map: Record<RolloutDecision, string> = {
    undecided: '放量决定：待复核',
    'continue-old': '决定：旧发布继续放量',
    'continue-candidate': '决定：候选继续放量',
    hold: '决定：暂缓放量',
  }
  return map[decision]
}
function decisionTagClass(decision: RolloutDecision): string {
  if (decision === 'continue-old' || decision === 'continue-candidate') return 'pass-tag'
  if (decision === 'hold') return 'fail-tag'
  return 'warn-tag'
}
function pathLabel(path: AcceptanceForm['deliveryPath']): string {
  const map: Record<AcceptanceForm['deliveryPath'], string> = {
    none: '尚未选择',
    'diagnostic-retest': '路径一：切换诊断 + 候选单独复测',
    'pause-await-attribution': '路径二：暂停原请求，等待完全归属测量',
    'clean-attribution': '完全归属交付',
  }
  return map[path]
}
function retestStatusLabel(status: RetestTask['status']): string {
  return { requested: '待执行', running: '图册测量中', completed: '已完成', cancelled: '已取消' }[status]
}
function retestStatusClass(status: RetestTask['status']): string {
  if (status === 'completed') return 'pass-tag'
  if (status === 'running') return 'warn-tag'
  if (status === 'cancelled') return 'fail-tag'
  return 'warn-tag'
}
function entryLabel(source: string): string {
  return { 'catalog-home': '图册首页首次查看', reopen: '重新打开', retest: '复测进入', query: '带版本参数进入' }[source] ?? source
}
function evidenceLabel(source: ProfileMeasurement['attributionSource']): string {
  return {
    'response-header': '响应头 X-Catalog-Release',
    'module-marker': '分包 PROFILE_RELEASE 标记',
    'segment-signature': '段签名比对',
    none: '无归属证据',
  }[source]
}
function retestUrl(task: RetestTask): string {
  return `/desk.html?retest=${encodeURIComponent(task.id)}&release=${encodeURIComponent(task.targetRelease)}`
}

const acceptanceCards = computed(() =>
  state.value.acceptances
    .map((acc) => {
      const linkedRetest = acc.retestTaskId
        ? state.value.retests.find((task) => task.id === acc.retestTaskId) ?? null
        : null
      return { acc, summary: buildRolloutSummary(acc, state.value), linkedRetest }
    })
    .sort((a, b) => {
      const rank = (status: AcceptanceForm['status']) =>
        status === '待复核' ? 0 : status === '待放量决定' ? 1 : status === '诊断已交付' || status === '已暂停' ? 2 : 3
      return rank(a.acc.status) - rank(b.acc.status) || b.acc.requestedAt - a.acc.requestedAt
    }),
)

const sortedOpens = computed(() => [...state.value.opens].sort((a, b) => b.openedAt - a.openedAt))
const sortedRetests = computed(() => [...state.value.retests].sort((a, b) => b.createdAt - a.createdAt))

function measurementById(id: string): ProfileMeasurement | undefined {
  return state.value.measurements.find((m) => m.id === id)
}
function latestActual(openId: string): ProfileMeasurement | null {
  const open = state.value.opens.find((item) => item.id === openId)
  if (!open || open.measurementIds.length === 0) return null
  const id = open.measurementIds[open.measurementIds.length - 1]
  return state.value.measurements.find((m) => m.id === id) ?? null
}
function latestVerdict(openId: string): AttributionVerdict | undefined {
  return latestActual(openId)?.verdict
}
function thresholdText(openId: string): string {
  const m = latestActual(openId)
  if (!m) return '—'
  if (m.verdict !== 'fully-attributed') return '不参与达标判定'
  return m.thresholdPass ? `达标（≤${m.thresholdMs}ms）` : `未达标（>${m.thresholdMs}ms）`
}

const filteredMeasurements = computed(() =>
  state.value.measurements
    .filter((m) => releaseFilter.value === 'all' || m.responseRelease === releaseFilter.value)
    .filter((m) => verdictFilter.value === 'all' || m.verdict === verdictFilter.value)
    .sort((a, b) => b.createdAt - a.createdAt),
)

function verdictCount(verdict: AttributionVerdict): number {
  return state.value.measurements.filter((m) => m.verdict === verdict).length
}
const genuineCount = computed(() => state.value.measurements.filter((m) => m.genuineBrowse).length)

const selectedChain = computed(() => {
  if (!selectedOpenId.value) return null
  const open = state.value.opens.find((item) => item.id === selectedOpenId.value)
  if (!open) return null
  const chainOpens = state.value.opens.filter((item) => item.chainId === open.chainId)
  const openIds = new Set(chainOpens.map((item) => item.id))
  return {
    chainId: open.chainId,
    opens: chainOpens.sort((a, b) => a.openedAt - b.openedAt),
    switches: state.value.switches
      .filter((event) => event.chainId === open.chainId || (event.openId && openIds.has(event.openId)))
      .sort((a, b) => a.at - b.at),
    measurements: state.value.measurements
      .filter((m) => m.chainId === open.chainId || openIds.has(m.openId))
      .sort((a, b) => a.createdAt - b.createdAt),
  }
})

interface ChainNode {
  kind: 'open' | 'switch' | 'measurement'
  at: number
  title: string
  detail: string
}
const chainNodes = computed<ChainNode[]>(() => {
  const chain = selectedChain.value
  if (!chain) return []
  const nodes: ChainNode[] = []
  for (const open of chain.opens) {
    nodes.push({
      kind: 'open',
      at: open.openedAt,
      title: `打开图册 ${open.id}（${entryLabel(open.entrySource)}）`,
      detail: `观测资格：${releaseName(open.qualifiedRelease)}；期间剖面分包请求 ${open.profileRequestCount} 次；状态 ${open.status}。`,
    })
  }
  for (const event of chain.switches) {
    nodes.push({
      kind: 'switch',
      at: event.at,
      title: `模拟切换发布：${event.fromRelease ? releaseShort(event.fromRelease) : '初始'} → ${releaseName(event.toRelease)}`,
      detail: `切换事件 ${event.id}，来源 ${event.source}${event.openId ? `，关联打开 ${event.openId}` : ''}。`,
    })
  }
  for (const measurement of chain.measurements) {
    nodes.push({
      kind: 'measurement',
      at: measurement.createdAt,
      title: `剖面响应测量 ${measurement.id}：${verdictLabel(measurement.verdict)}`,
      detail: `资格 ${releaseName(measurement.qualifiedRelease)} ｜ 实际归属 ${releaseName(measurement.responseRelease)} ｜ 加载 ${measurement.durationMs}ms（阈值 ${measurement.thresholdMs}ms）｜ 证据 ${evidenceLabel(measurement.attributionSource)} ｜ 实际渲染 ${measurement.displayedSegmentCount || measurement.segmentCount} 段${measurement.crossedSwitch ? ' ｜ 等待窗口内发生切换' : ''}。`,
    })
  }
  return nodes.sort((a, b) => a.at - b.at)
})

function selectOpen(id: string) {
  selectedOpenId.value = selectedOpenId.value === id ? null : id
}
function focusMeasurement(id: string) {
  const m = measurementById(id)
  if (m) selectedOpenId.value = m.openId
}

function chooseDiagnostic(acceptanceId: string) {
  const result = deliverAsSwitchDiagnostic(acceptanceId)
  actionMessage.value = result.message
  refresh()
}
function choosePause(acceptanceId: string) {
  const result = pauseOriginalUntilAttributed(acceptanceId)
  actionMessage.value = result.message
  refresh()
}
function decide(acceptanceId: string, decision: 'continue-old' | 'continue-candidate' | 'hold') {
  const result = confirmRolloutDecision(acceptanceId, decision)
  actionMessage.value = result.message
  refresh()
}

function resetData() {
  if (window.confirm('确定清空图册发布取证记录并恢复初始种子数据吗？（不影响工作台其他模块数据）')) {
    resetForensics()
    selectedOpenId.value = null
    actionMessage.value = '取证数据已重置为初始种子（含旧发布达标证据与待复核验收单）'
    refresh()
  }
}

function exportJson() {
  const payload = {
    exportedAt: new Date().toISOString(),
    storageKey,
    ...state.value,
    acceptancesWithSummary: state.value.acceptances.map((acc) => buildRolloutSummary(acc, state.value)),
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `catalog-release-forensics-${Date.now()}.json`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
  actionMessage.value = '已导出发布归属取证 JSON'
}
</script>

<style scoped>
.release-review-page .section-title {
  font-size: 18px;
  margin: 22px 0 6px;
  color: #163e32;
}
.section-hint { margin: 0 0 10px; font-size: 13px; color: var(--muted, #50665e); }
.review-section { margin-bottom: 8px; }
.forensics-toast {
  background: #dce9cc;
  border: 1px solid #b7cfa9;
  color: #163e32;
  border-radius: 8px;
  padding: 9px 14px;
  font-size: 13px;
  margin: 8px 0 12px;
}
.pass-text { color: #1b5e21; }
.mix-text { color: #9b2c2c; }
.unknown-text { color: #334155; }
.mono { font-family: 'IBM Plex Mono', ui-monospace, monospace; font-size: 12px; white-space: nowrap; }

.acceptance-list { display: flex; flex-direction: column; gap: 14px; }
.acceptance-card {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 12px;
  padding: 16px 18px;
  border-left: 5px solid #708c70;
}
.acceptance-card.acc-status-待复核 { border-left-color: #b42318; }
.acceptance-card.acc-status-诊断已交付,
.acceptance-card.acc-status-已暂停 { border-left-color: #b7791f; }
.acceptance-card.acc-status-待放量决定 { border-left-color: #1f6feb; }
.acceptance-card.acc-status-已决定 { border-left-color: #1b5e21; }
.acceptance-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.acceptance-head h4 { margin: 4px 0 0; font-size: 16px; }
.acceptance-id { color: var(--muted, #50665e); }
.acceptance-tags { display: flex; gap: 8px; flex-wrap: wrap; }
.acceptance-meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 8px 18px;
  margin: 12px 0 6px;
}
.acceptance-meta dt { font-size: 12px; color: var(--muted, #50665e); }
.acceptance-meta dd { margin: 2px 0 0; font-size: 13px; font-weight: 600; }
.acceptance-purpose { font-size: 13px; color: #344e40; margin: 6px 0 12px; }

.rollout-conclusion {
  background: #f5f7f4;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  padding: 12px 14px;
  margin: 10px 0;
}
.conclusion-headline { margin: 0 0 6px; font-weight: 700; font-size: 14px; color: #163e32; }
.conclusion-lines { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 4px; }
.conclusion-lines li { font-size: 13px; color: #27443a; }
.conclusion-answer {
  margin: 10px 0 0;
  padding-top: 8px;
  border-top: 1px dashed var(--border, #cfdbd5);
  font-size: 13.5px;
  font-weight: 700;
  color: #163e32;
}

.linked-observations { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; font-size: 12.5px; }
.linked-label { color: var(--muted, #50665e); }
.observation-link { font-size: 12.5px; }

.path-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
.path-btn { text-align: left; min-height: 52px; line-height: 1.45; white-space: normal; }
.path-a { border-color: #b7791f; color: #7c4a03; background: #fffaf0; }
.path-b { border-color: #1f6feb; color: #174ea6; background: #f4f8ff; }
.path-decisions { display: flex; gap: 10px; margin-top: 12px; flex-wrap: wrap; }

.retest-inline {
  margin-top: 12px;
  border: 1px dashed #9eafa4;
  border-radius: 10px;
  padding: 12px 14px;
  background: #fafcf9;
}
.retest-inline-head { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; font-size: 13px; }
.retest-id { font-weight: 700; color: #163e32; }
.retest-reason { margin: 6px 0 10px; font-size: 12.5px; color: var(--muted, #50665e); }
.retest-inline-actions { display: flex; flex-wrap: wrap; gap: 10px; }

.acceptance-events { margin-top: 10px; font-size: 12.5px; }
.acceptance-events summary { cursor: pointer; color: var(--muted, #50665e); }
.acceptance-events ol { margin: 8px 0 0; padding-left: 22px; display: flex; flex-direction: column; gap: 6px; }
.acceptance-events time { color: var(--muted, #50665e); margin-right: 8px; font-family: monospace; }

.clickable-row { cursor: pointer; }
.clickable-row.selected { background: #e6ede7; }
.chain-detail {
  margin-top: 12px;
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 12px;
  padding: 14px 18px;
}
.chain-detail h4 { margin: 0 0 12px; font-size: 15px; }
.chain-timeline { list-style: none; margin: 0; padding: 0; }
.chain-timeline li { display: grid; grid-template-columns: 150px 18px 1fr; gap: 8px; align-items: start; padding-bottom: 14px; position: relative; }
.chain-timeline li::before {
  content: '';
  position: absolute;
  left: 166px;
  top: 14px;
  bottom: -2px;
  width: 2px;
  background: var(--border, #cfdbd5);
}
.chain-timeline li:last-child::before { display: none; }
.chain-time { font-size: 11.5px; color: var(--muted, #50665e); font-family: monospace; padding-top: 2px; }
.chain-dot { width: 10px; height: 10px; border-radius: 50%; margin-top: 5px; background: #708c70; z-index: 1; }
.chain-node-switch .chain-dot { background: #d97706; }
.chain-node-measurement .chain-dot { background: #1f6feb; }
.chain-body strong { font-size: 13.5px; }
.chain-body p { margin: 2px 0 0; font-size: 12.5px; color: #344e40; }

.review-filter { margin: 10px 0; }
.review-filter select { font: inherit; padding: 7px 10px; border: 1px solid #9eafa4; border-radius: 6px; background: #fff; }
.retest-reason-cell { min-width: 220px; font-size: 12.5px; }

@media (max-width: 860px) {
  .path-actions { grid-template-columns: 1fr; }
  .chain-timeline li { grid-template-columns: 1fr; }
  .chain-timeline li::before, .chain-dot { display: none; }
}
</style>
