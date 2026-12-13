const assert = require('node:assert/strict');
const chromium = require('@sparticuz/chromium');
const playwright = require('playwright-core');
const { BASE_URL, ONTOPANDA_ADMIN_PASSWORD } = process.env;

async function checkInstances(page, origin) {
  const dialog = page.getByRole('dialog');
  const button = name => page.getByRole('button', {name});
  const menu = name => page.locator('.app-sider').getByText(name, {exact:true}).click();
  async function choose(label, option) {
    const input = dialog.getByLabel(label);
    await input.focus();
    await page.keyboard.press('ArrowDown');
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').filter({hasText:option}).first().click();
  }
  await menu('建模中心');
  await page.getByText('PartRevision', {exact:true}).first().waitFor();
  // Only these calls go to the isolated PostgreSQL fixture, without forwarding credentials.
  await page.route(url => url.origin === origin && /^\/admin\/v1\/(modeling|instances)(\/|$)/.test(url.pathname), async route => {
    const req = route.request();
    const url = new URL(req.url());
    const response = await page.request.fetch('http://127.0.0.1:18512' + url.pathname + url.search, {
      method: req.method(), headers: {'Content-Type':'application/json'},
      data: req.postData() ?? undefined, maxRedirects: 0,
    });
    console.log('Fixture', url.pathname, response.status());
    await route.fulfill({response});
  });
  console.log('Checking project template');
  await button('新建模型').click();
  await choose('起始模板', '项目协作');
  await dialog.getByLabel('模型名称').fill('验收项目');
  await dialog.getByLabel('模型标识').fill('BrowserProject');
  await button('开始建模').click();
  await button('保存草稿').click();
  await button('发布版本').click();
  await dialog.getByLabel('发布说明').fill('测试首版');
  await button('确认发布').click();
  await page.getByText('版本已发布', {exact:true}).waitFor();
  await menu('实例中心');
  async function create(kind, key, title) {
    console.log('Checking new instance', kind);
    await button('新建实例').click();
    await choose('对象类型', kind);
    await dialog.getByLabel('实例编号').fill(key);
    await dialog.getByLabel('实例名称').fill(title);
    if (key === 'T-1') await choose('completed', '否');
    await button('保存实例').click();
    await button(title).waitFor();
  }
  await create('项目 · Project', 'P-1', '电机升级项目');
  await create('任务 · Task', 'T-1', '核对物料清单');
  await page.locator('.ant-descriptions').getByText('否', {exact:true}).waitFor();
  await button('电机升级项目').click();
  console.log('Checking relationship dialog');
  await button('建立关联').click();
  await choose('关系类型', '包含任务');
  await choose(/终点/, '核对物料清单');
  await button('确认关联').click();
  await page.locator('.neighbors').getByRole('button', {name:/T-1/}).first().click();
  await page.locator('.neighbors').getByText('电机升级项目 · P-1', {exact:true}).waitFor();
  await button('解除关联 P-1').click();
  await button('确认解除').click();
  await page.getByText('0 条关联', {exact:true}).waitFor();
  console.log('PASS isolated template publication, instances, false boolean, graph navigation and disconnect');
}

// Exercise the client-side role boundary without changing shared accounts or issuing real credentials.
async function checkLimitedRoutes(browser) {
  const page = await browser.newPage();
  const calls = [];
  try {
    await page.route('http://127.0.0.1/**', async route => {
      const {pathname: path} = new URL(route.request().url());
      if (!path.startsWith('/admin/')) {
        return route.fulfill({response: await route.fetch({url:BASE_URL + path})});
      }
      calls.push(path);
      if (path === '/admin/v1/login') return route.fulfill({json:{access_token:'browser-fixture'}});
      if (path === '/admin/v1/me') return route.fulfill({json:{id:'9', roles:[], tenantId:'7', username:'visitor'}});
      return route.fulfill({status:403, json:{reason:'FORBIDDEN'}});
    });
    await page.goto('http://127.0.0.1/ontology/studio');
    await page.getByLabel('账号', {exact:true}).fill('visitor');
    await page.getByLabel('密码', {exact:true}).fill('fixture');
    await page.locator('button[type=submit]').click();
    await page.getByText('没有访问权限', {exact:true}).waitFor();
    const nav = page.locator('.app-sider');
    await nav.getByText('本体模型', {exact:true}).waitFor();
    assert.equal(await nav.getByText(/建模中心|实例中心|系统管理|开发者/).count(), 0);
    assert.deepEqual(calls, ['/admin/v1/login', '/admin/v1/me']);
    console.log('PASS simulated restricted profile, hidden menus and deep link denied');
  } finally {
    await page.close();
  }
}

async function check() {
  const resp = await fetch(BASE_URL + '/', {redirect: 'error'});
  assert.equal(resp.status, 200);
  assert.match(await resp.text(), /OntoPanda/);
  for (const path of ['/admin/v1/model', '/admin/v1/users', '/admin/v1/org-units', '/admin/v1/roles',
    '/admin/v1/me', '/admin/v1/perm-codes', '/admin/v1/menus', '/admin/v1/permissions', '/admin/v1/instances?id=plm&version=1', '/admin/v1/modeling', '/admin/v1/modeling/snapshot?id=plm', '/model.json', '/admin/v1/scripts']) {
    const r = await fetch(BASE_URL + path);
    console.log('Anonymous', path, r.status);
    assert([401, 403, 404].includes(r.status));
  }
  for (const path of ['modeling/draft', 'modeling/publish', 'instances/save', 'instances/connect', 'instances/disconnect']) {
    const r = await fetch(BASE_URL + '/admin/v1/' + path, {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: '{}',
    });
    console.log('Anonymous POST', path, r.status);
    assert([401, 403].includes(r.status));
  }
  // Keep browser environment isolated from the test account secret.
  const executablePath = await chromium.executablePath();
  const browser = await playwright.chromium.launch({
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-software-rasterizer'],
    headless: true,
    env: {
      PATH: process.env.PATH, HOME: '/tmp', TMPDIR: '/tmp',
      FONTCONFIG_PATH: process.env.FONTCONFIG_PATH || '/tmp/fonts',
      LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH || '/tmp/al2023/lib',
    },
  });
  try {
    const page = await browser.newPage({viewport: {width: 1366, height: 848}});
    page.setDefaultTimeout(30000);
    page.on('pageerror', err => console.log('Page error', err.name, err.stack?.split('\n')[1]?.slice(0,120)));
    page.on('response', r => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith('/admin/')) console.log('Browser', path, r.status());
    });
    if (BASE_URL.startsWith('http:')) {
      const probe = await page.request.get('https://onto.panda.chaoa.xyz/healthz', {timeout: 30000, maxRedirects: 0});
      assert.equal(probe.status(), 200);
      assert.equal((await probe.text()).trim(), 'ok');
      console.log('PASS HTTPS certificate and health endpoint');
    }
    let origin = BASE_URL;
    if (BASE_URL.startsWith('http:')) {
      // Chromium enables Web Crypto on loopback. Forward every request to the actual candidate.
      origin = 'http://127.0.0.1';
      await page.route(origin + '/**', async route => {
        const url = new URL(route.request().url());
        if (route.request().method() === 'POST' && /^\/admin\/v1\/(instances|modeling)\//.test(url.pathname)) {
          throw new Error('Fixture writes may not reach the shared database');
        }
        const response = await route.fetch({url: BASE_URL + url.pathname + url.search});
        await route.fulfill({response});
      });
    }
    const errors = [];
    page.on('pageerror', err => errors.push(err.name));
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) console.log('Route', new URL(frame.url()).pathname);
    });
    await page.goto(origin + '/', {waitUntil: 'networkidle'});
    assert(await page.evaluate(() => !!crypto.subtle), 'Web Crypto is not available');
    await page.waitForURL('**/auth/login**');
    console.log('PASS root redirected to login');
    await page.getByLabel('账号', {exact:true}).fill('admin');
    await page.getByLabel('密码', {exact:true}).fill(ONTOPANDA_ADMIN_PASSWORD);
    const waitLogin = page.waitForResponse(r => r.url().endsWith('/admin/v1/login'));
    await page.locator('button[type=submit]').click();
    const login = await waitLogin.catch(async err => {
      console.log('Validation errors', await page.locator('.ant-form-item-explain-error').count(),
        'alerts', await page.locator('.ant-alert').count());
      throw err;
    });
    assert.equal(login.status(), 200, (await login.json()).reason || 'login failed');
    await page.waitForURL('**/home');
    const workspace = page.locator('main.ant-layout-content');
    const labels = page.locator('.tabsbar-container .tabsbar-tab-label');
    await workspace.getByText('对象关系分布', {exact:true}).waitFor();
    assert.deepEqual(await labels.allTextContents(), ['首页']);
    assert.equal(await page.locator('.ant-tabs-tab-remove').count(), 0);
    assert(await page.locator('.app-sider img[src="/assets/ontopanda.svg"]').evaluate(img => img.naturalWidth > 0));
    assert.equal(await page.locator('link[rel=icon]').first().getAttribute('href'), '/assets/ontopanda.svg');
    await workspace.getByRole('button', {name:'工程变更单'}).click();
    await workspace.getByText('工程变更单 · 关联明细').waitFor();
    await page.setViewportSize({width:390, height:844});
    await page.getByRole('button', {name:'打开导航'}).waitFor();
    assert(await workspace.evaluate(el => el.scrollWidth <= el.clientWidth && getComputedStyle(el).paddingLeft === '8px'));
    await page.setViewportSize({width:1366, height:848});
    await workspace.getByRole('button', {name:/查看模型/}).click();
    await page.waitForURL('**/ontology/model');
    await workspace.getByText('物料版本', {exact:true}).first().waitFor();
    assert.deepEqual(await labels.allTextContents(), ['首页','本体模型']);
    const spacing = await workspace.evaluate(el => {
      const frame = el.getBoundingClientRect();
      const content = el.querySelector('.ant-card').getBoundingClientRect();
      return [Math.round(content.x - frame.x), Math.round(content.y - frame.y)];
    });
    assert.deepEqual(spacing, [12,12]);
    assert.equal(await workspace.getByText('本体模型', {exact:true}).count(), 0);
    console.log('PASS dashboard drilldown, SVG logo, pinned home, single page title and 12/8px insets');
    await page.getByText('物料版本', {exact:true}).first().click();
    const details = page.getByRole('dialog');
    await details.waitFor();
    const description = await details.innerText();
    assert(description.includes('revision') && description.includes('itemRole'), 'Missing revision fields');
    assert(description.includes('usesRevision'), 'Missing BOM relation');
    console.log('PASS PartRevision fields and BOM relation');
    await page.keyboard.press('Escape');
    await details.waitFor({state: 'hidden'});
    const sidebar = page.locator('.app-sider');
    await sidebar.getByText('建模中心', {exact:true}).waitFor();
    const action = name => page.getByRole('button', {name, exact:true});
    await action('折叠侧栏').click();
    await action('展开侧栏').click();
    const toggle = page.getByRole('button', {name:/^(深色|浅色)主题$/});
    const theme = await toggle.getAttribute('aria-label');
    const bg = () => page.locator('.ant-table').first().evaluate(el => getComputedStyle(el).backgroundColor);
    const initial = await bg();
    await toggle.click();
    await action(theme === '深色主题' ? '浅色主题' : '深色主题').waitFor();
    await page.waitForFunction(c => getComputedStyle(document.querySelector('.ant-table')).backgroundColor !== c, initial);
    await toggle.click();
    await action(theme).waitFor();
    await action('偏好设置').click();
    await page.locator('.ant-drawer-content:visible, .ant-drawer-section:visible').first().waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.ant-drawer-content:visible, .ant-drawer-section:visible').first().waitFor({state:'hidden'});
    await sidebar.getByText('系统管理', {exact:true}).click();
    console.log('PASS GoWind sidebar, theme and role menu');
    for (const [text, path] of [['用户','users'], ['组织','org-units'], ['角色','roles'], ['菜单','menus'], ['权限','permissions']]) {
      console.log('Checking', path);
      const loaded = page.waitForResponse(r => new URL(r.url()).pathname === '/admin/v1/' + path);
      await sidebar.getByText(text, {exact: true}).first().click();
      await page.waitForURL('**/system/' + path);
      const res = await loaded;
      assert.equal(res.status(), 200);
      const count = (await res.json()).items?.length ?? 0;
      console.log(path, count, 'rows');
      if (['users','roles','permissions'].includes(path)) assert(count > 0);
    }
    const tabs = page.locator('.tabsbar-container');
    await tabs.getByText('用户', {exact:true}).click();
    await page.waitForURL('**/system/users');
    await page.goBack({waitUntil:'commit'});
    await page.waitForURL('**/system/permissions');
    console.log('PASS tab navigation and browser history');
    await sidebar.getByText('开发者', {exact:true}).click();
    await sidebar.getByText('页面模板', {exact:true}).click();
    await workspace.getByPlaceholder('搜索名称或标识').fill('Directory');
    await workspace.getByText('列表与详情', {exact:true}).click();
    await page.getByRole('dialog').getByText('src/pages/ontology/Directory.tsx').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({state:'hidden'});
    await sidebar.getByText('组件规范', {exact:true}).click();
    await workspace.getByText('校验示例').click();
    await workspace.getByText('请输入名称').waitFor();
    await workspace.getByPlaceholder('例如，物料清单').fill('示例');
    await workspace.getByText('校验示例').click();
    await workspace.getByText('示例校验通过', {exact:true}).waitFor();
    await sidebar.getByText('图标与标志', {exact:true}).click();
    await workspace.getByPlaceholder('搜索图标名称').fill('lucide:boxes');
    await workspace.getByText('lucide:boxes', {exact:true}).waitFor();
    await workspace.getByText('操作图标').click();
    await workspace.getByText('SaveOutlined', {exact:true}).waitFor();
    await sidebar.getByRole('button', {name:'OntoPanda 首页'}).click();
    await page.waitForURL('**/home');
    assert.equal(await page.getByText('未知页面', {exact:true}).count(), 0);
    console.log('PASS developer templates, form validation, icon lookup and logo navigation');
    const authRequest = page.waitForRequest(r => new URL(r.url()).pathname === '/admin/v1/modeling');
    await page.getByText('建模中心', {exact:true}).first().click();
    await page.getByText('PartRevision', {exact: true}).first().waitFor();
    const authorization = await (await authRequest).headerValue('authorization');
    assert(authorization);
    for (const action of ['draft', 'publish']) {
      const response = await page.request.post(BASE_URL + '/admin/v1/modeling/' + action, {
        headers: {authorization}, data: {id: 'invalid-id'}, maxRedirects: 0,
      });
      assert.equal(response.status(), 400);
      assert.equal((await response.json()).reason, 'INVALID_MODEL');
    }
    console.log('PASS authenticated draft and publish validation');
    await page.getByRole('button', {name:'新建模型'}).click();
    await details.getByLabel('模型名称').fill('临时验证');
    await details.getByLabel('模型标识').fill('Check' + Date.now());
    await details.getByRole('button', {name:'开始建模'}).click();
    await page.getByRole('button', {name:'添加对象'}).click();
    await details.getByLabel('对象名称').fill('项目任务');
    await details.getByLabel('对象标识').fill('Task');
    await details.getByRole('button', {name:'添加属性'}).click();
    await details.getByLabel('属性标识').fill('dueDate');
    await details.getByRole('button', {name:'应用修改'}).click();
    await page.getByText('dueDate', {exact:true}).waitFor();
    await page.getByRole('tab', {name:/^关系/}).click();
    await page.getByRole('button', {name:'添加关系'}).click();
    await details.getByLabel('关系名称').fill('依赖任务');
    await details.getByLabel('关系标识').fill('dependsOn');
    for (const label of ['起点对象', '终点对象']) {
      await details.getByLabel(label).focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
    }
    await details.getByRole('button', {name:'应用修改'}).click();
    await page.getByText('dependsOn', {exact:true}).waitFor();
    assert(await page.getByRole('button', {name:'保存草稿'}).isEnabled());
    assert(await page.getByRole('button', {name:'发布版本'}).isDisabled());
    await page.getByText('本体模型', {exact:true}).first().click();
    await page.getByRole('button', {name:'继续编辑'}).click();
    await page.getByText('dependsOn', {exact:true}).waitFor();
    await sidebar.getByText('本体模型', {exact:true}).click();
    await page.getByRole('button', {name:'丢弃修改'}).click();
    await page.getByText('PartRevision', {exact:true}).first().waitFor();
    console.log('PASS studio, unsaved object, field, relation and unsaved-change guard');
    for (const path of ['', '/save', '/connect', '/disconnect']) {
      const response = await page.request.fetch(BASE_URL + '/admin/v1/instances' + path, {
        method: path ? 'POST' : 'GET', headers: { authorization }, maxRedirects: 0,
        ...(path ? {data: {id:'invalid-id',version:1}} : {params: {id:'invalid-id',version:'1'}}),
      });
      assert.equal(response.status(), 400);
      assert.equal((await response.json()).reason, 'INVALID_MODEL');
    }
    await sidebar.getByText('实例中心', {exact:true}).click();
    await page.getByText(/^(暂无已发布模型|实例目录)$/).first().waitFor();
    console.log('PASS instance access and invalid write rejection');
    if (BASE_URL.startsWith('http:')) await checkInstances(page, origin);
    await page.setViewportSize({width:390, height:844});
    await action('打开导航').click();
    await page.getByRole('dialog').getByText('本体模型', {exact:true}).click();
    await page.waitForURL('**/ontology/model');
    await page.getByRole('dialog').waitFor({state:'hidden'});
    await page.setViewportSize({width:1366, height:848});
    console.log('PASS mobile navigation');
    const loggedOut = page.waitForResponse(r => r.url().endsWith('/admin/v1/logout'));
    await page.getByRole('button', {name: /退\s*出/}).click();
    assert.equal((await loggedOut).status(), 200);
    await page.getByText('登录工作台', {exact:true}).waitFor();
    await page.setViewportSize({width:390, height:844});
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.goBack({waitUntil:'commit'});
    await page.waitForURL('**/auth/login**');
    assert.equal(await page.locator('.app-sider').count(), 0);
    console.log('PASS logout back navigation denied');
    assert.deepEqual(errors, []);
    if (BASE_URL.startsWith('http:')) await checkLimitedRoutes(browser);
    console.log('PASS login, model, directory, logout, mobile width');
  } finally {
    await browser.close();
  }
}
check().catch(err => {
  console.error(err.name, err.message.split('\n')[0].slice(0,180), err.stack.split('\n').find(s => s.includes('browser.cjs:')));
  process.exitCode = 1;
});
