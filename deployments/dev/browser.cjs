const assert = require('node:assert/strict');
const chromium = require('@sparticuz/chromium');
const playwright = require('playwright-core');
const { BASE_URL, ONTOPANDA_ADMIN_PASSWORD } = process.env;

async function checkInstances(page, origin) {
  const dialog = page.getByRole('dialog');
  const button = name => page.getByRole('button', {name});
  const menu = name => page.getByText(name, {exact:true}).first().click();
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

async function check() {
  const resp = await fetch(BASE_URL + '/', {redirect: 'error'});
  assert.equal(resp.status, 200);
  assert.match(await resp.text(), /OntoPanda/);
  for (const path of ['/admin/v1/model', '/admin/v1/users', '/admin/v1/org-units', '/admin/v1/roles',
    '/admin/v1/me', '/admin/v1/instances?id=plm&version=1', '/admin/v1/modeling', '/admin/v1/modeling/snapshot?id=plm', '/model.json', '/admin/v1/scripts']) {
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
    page.on('pageerror', err => console.log('Page error', err.name));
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
    await page.goto(origin, {waitUntil: 'networkidle'});
    assert(await page.evaluate(() => !!crypto.subtle), 'Web Crypto is not available');
    console.log('Login form loaded');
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
    await page.getByText('物料版本', {exact:true}).first().click();
    const details = page.getByRole('dialog');
    await details.waitFor();
    const description = await details.innerText();
    assert(description.includes('revision') && description.includes('itemRole'), 'Missing revision fields');
    assert(description.includes('usesRevision'), 'Missing BOM relation');
    console.log('PASS PartRevision fields and BOM relation');
    await page.keyboard.press('Escape');
    await details.waitFor({state: 'hidden'});
    for (const [text, path] of [['用户','users'], ['组织','org-units'], ['角色','roles']]) {
      console.log('Checking', path);
      const loaded = page.waitForResponse(r => new URL(r.url()).pathname === '/admin/v1/' + path);
      await page.getByText(text, {exact: true}).first().click();
      const res = await loaded;
      assert.equal(res.status(), 200);
      const count = (await res.json()).items?.length ?? 0;
      console.log(path, count, 'rows');
      if (path !== 'org-units') assert(count > 0);
    }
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
    await page.getByText('实例中心', {exact:true}).first().click();
    await page.getByText(/^(暂无已发布模型|实例目录)$/).first().waitFor();
    console.log('PASS instance access and invalid write rejection');
    if (BASE_URL.startsWith('http:')) await checkInstances(page, origin);
    const loggedOut = page.waitForResponse(r => r.url().endsWith('/admin/v1/logout'));
    await page.getByRole('button', {name: /退\s*出/}).click();
    assert.equal((await loggedOut).status(), 200);
    await page.getByText('登录工作台', {exact:true}).waitFor();
    await page.setViewportSize({width:390, height:844});
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    console.log('PASS login, model, directory, logout, mobile width');
  } finally {
    await browser.close();
  }
}
check().catch(err => {
  console.error(err.name, err.message.split('\n')[0].slice(0,180), err.stack.split('\n').find(s => s.includes('browser.cjs:')));
  process.exitCode = 1;
});
