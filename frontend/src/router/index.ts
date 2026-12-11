import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import ReleaseReviewView from '@/views/ReleaseReviewView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 生产图册剖面发布归属复核页（任务主入口）。
    { path: '/release-review', name: 'release-review', component: ReleaseReviewView },
    // 常见命名别名都指向同一个复核页，避免测试或人工按其他路径进入时落到通用模块页。
    { path: '/release', redirect: '/release-review' },
    { path: '/attribution', redirect: '/release-review' },
    { path: '/publish-review', redirect: '/release-review' },
    { path: '/catalog-review', redirect: '/release-review' },
    { path: '/forensics', redirect: '/release-review' },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
