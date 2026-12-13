/**
 * 列表页高度契约巡检（Layer 3 视觉回归网，2026-10-22）。
 *
 * 契约：每个列表页的表格卡（最后一个 .ant-pro-card）底边应贴合内容容器
 * （.content-container）底边，间距 = 容器 padding(16px) + 边框 ≈ 19px（容差 ±4）；
 * fixed 容器内不得有可见内容被 overflow 裁掉。
 *
 * 部署后在 K8s 浏览器任务中运行 pnpm run test:list-height。
 * BASE_URL 为候选服务地址，PLAYWRIGHT_STORAGE_STATE 为该轮测试登录态文件路径。
 * CHROMIUM_PATH 可指定容器内 Chromium 可执行文件。
 */
import { chromium } from 'playwright-core';

const { BASE_URL, PLAYWRIGHT_STORAGE_STATE, CHROMIUM_PATH } = process.env;
if (!BASE_URL || !PLAYWRIGHT_STORAGE_STATE) {
  throw new Error('需要 BASE_URL 和 PLAYWRIGHT_STORAGE_STATE');
}

/** 有 ListTable 的列表路由（对照 src/router/modules/*.tsx；新增列表页请同步此表） */
const LIST_ROUTES = [
  '/ai/agents', '/ai/knowledge', '/ai/providers', '/ai/usage',
  '/internal-message/categories', '/internal-message/inbox', '/internal-message/messages',
  '/log/api-audit-logs', '/log/data-access-audit-logs', '/log/login-audit-logs',
  '/log/operation-audit-logs', '/log/permission-audit-logs', '/log/policy-evaluation-logs',
  '/notification/channels', '/notification/deliveries', '/notification/rules', '/notification/templates',
  '/opm/org-units', '/opm/positions', '/opm/users',
  '/permission/apis', '/permission/codes', '/permission/menus', '/permission/roles',
  '/system/access-keys', '/system/configs', '/system/dict', '/system/files', '/system/languages',
  '/system/login-policies', '/system/monitor-alerts', '/system/online-sessions', '/system/scripts',
  '/system/tasks', '/tenant/members', '/tenant/plans',
];

/** 页内度量：卡底贴合度 + fixed 容器内容裁剪。
 *  容器两种合法形态：.content-container（ContentContainer 包装，卡底 gap≈19=16padding+边框）
 *  或裸 .page-container-content（历史页面直包，hook 把分页器钉到容器底，gap≈2）。 */
const MEASURE = () => {
  const cc = document.querySelector('.content-container');
  const container = cc ?? document.querySelector('.page-container-content');
  if (!container) return { hasContainer: false, fixed: false };
  const r = (el) => el.getBoundingClientRect();
  const out = { hasContainer: true, fixed: !!cc && cc.className.includes('--fixed'), kind: cc ? 'cc' : 'pcc' };
  const cards = document.querySelectorAll('.ant-pro-card');
  const lastCard = cards[cards.length - 1];
  if (lastCard) out.gap = Math.round(r(container).bottom - r(lastCard).bottom);
  if (out.fixed) {
    const cRect = r(container);
    const body = document.querySelector('.ant-table-body');
    let clipped = 0;
    container.querySelectorAll('*').forEach((el) => {
      if (el.children.length > 0) return;
      const tag = el.tagName;
      if (tag === 'COL' || tag === 'COLGROUP') return;
      if (body && body.contains(el)) return; // 表体内部滚动属正常
      const cls = String(el.className ?? '');
      if (cls.includes('sr-only') || el.getAttribute('aria-hidden') === 'true') return;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return;
      if (Math.round(r(el).bottom) > cRect.bottom + 6) clipped += 1;
    });
    out.clipped = clipped;
  }
  return out;
};

/** 期望 gap 基线（按容器形态） */
const GAP_BASELINE = { cc: 19, pcc: 2 };

const failures = [];
const browser = await chromium.launch({ executablePath: CHROMIUM_PATH, headless: process.env.HEADLESS !== 'false' });
try {
  const page = await browser.newPage({ storageState: PLAYWRIGHT_STORAGE_STATE, viewport: { width: 1440, height: 900 } });
  for (const route of LIST_ROUTES) {
    await page.goto(BASE_URL + route, { waitUntil: 'domcontentloaded' });
    // 等表格出现后连续采样，gap 连续两次一致才算稳定（hook 的 1.5s 兜底计时器/
    // 主从双表异步加载都会让早采样读到过渡值）
    let m = null;
    let prevGap;
    for (let i = 0; i < 14; i++) {
      await page.waitForTimeout(600);
      m = await page.evaluate(MEASURE);
      if (m.gap !== undefined && m.gap === prevGap) break;
      prevGap = m.gap;
    }
    const problems = [];
    if (new URL(page.url()).pathname !== route) problems.push('页面发生跳转，请确认登录态和路由');
    if (m.gap === undefined) problems.push('未找到待检查的表格卡片');
    if (!m.hasContainer) problems.push('无 .content-container/.page-container-content');
    const baseline = GAP_BASELINE[m.kind] ?? 19;
    if (m.gap !== undefined && Math.abs(m.gap - baseline) > 4) {
      problems.push(`gap=${m.gap}（期望 ${baseline}±4）`);
    }
    if (m.fixed && m.clipped > 0) problems.push(`${m.clipped} 个可见元素被容器裁剪`);
    if (problems.length > 0) {
      failures.push({ route, problems });
      console.error(`✗ ${route}  ${problems.join('；')}`);
    } else {
      console.log(`✓ ${route}  [${m.kind}] gap=${m.gap ?? '-'} clipped=${m.clipped ?? 0}`);
    }
  }
} finally {
  await browser.close();
}
if (failures.length > 0) {
  console.error(`\n${failures.length}/${LIST_ROUTES.length} 个列表页违反高度契约`);
  process.exit(1);
}
console.log(`\n全部 ${LIST_ROUTES.length} 个列表页高度契约通过`);
