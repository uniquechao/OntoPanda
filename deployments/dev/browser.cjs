const assert = require('node:assert/strict');
const chromium = require('@sparticuz/chromium');
const playwright = require('playwright-core');
const { BASE_URL, ONTOPANDA_ADMIN_PASSWORD } = process.env;

async function checkBrand(page, workspace) {
  const gallery = workspace.getByRole('region', {name:'品牌资源'});
  await gallery.getByText('独立标志', {exact:true}).waitFor();
  await gallery.locator('img').evaluateAll(images => Promise.all(images.map(i => i.decode())));
  assert.equal(await gallery.locator('img').count(), 9);
  assert.equal(await gallery.locator('a[href$="horizontal-login.svg"]').count(), 1);
  assert.equal(await gallery.locator('a[href$="loading.svg"]').count(), 1);
  await gallery.getByText('#64EAB8', {exact:true}).waitFor();
  if (BASE_URL.startsWith('http:')) {
    await workspace.screenshot({path:'/evidence/example-brand.png', animations:'disabled'});
  }
  await gallery.getByText('深色背景', {exact:true}).click();
  await gallery.locator('img[src$="signature-dark.svg"]').waitFor();
  await gallery.locator('img').evaluateAll(images => Promise.all(images.map(i => i.decode())));
  assert.equal(await gallery.locator('a[href$="horizontal-dark.png"]').count(), 1);
  assert.equal(await gallery.locator('a[href$="wordmark-dark.svg"]').count(), 1);
  assert.equal(await gallery.locator('img[src$="horizontal-login.svg"]').count(), 1);
  if (BASE_URL.startsWith('http:')) {
    await workspace.screenshot({path:'/evidence/example-night.png', animations:'disabled'});
  }
  await gallery.evaluate(async () => {
    await Promise.all(['symbol', 'horizontal', 'horizontal-login', 'signature', 'symbol-dark', 'horizontal-dark', 'signature-dark',
      'touch', 'share', 'favicon'].flatMap(name => ['svg', 'png'].map(async extension => {
      const image = new Image();
      image.src = '/assets/brand/' + name + '.' + extension;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, 480, 480);
      const pixel = (x, y) => ctx.getImageData(x,y,1,1).data;
      const opaque = ['touch','share'].includes(name);
      if (pixel(0,0)[3] !== (opaque ? 255 : 0)) throw Error('Background ' + image.src);
      if (name === 'horizontal-login') {
        // Check outside both ears, the forehead and the link, plus the white face.
        const edge = [[37,40], [88,40], [62,66], [24,435]];
        if (edge.some(([x,y]) => pixel(x,y)[3] !== 0) || !pixel(62,130).every(v => v === 255)) {
          throw Error('Login logo outline or face ' + image.src);
        }
      }
      if (name.startsWith('symbol')) {
        if (pixel(110,357)[3] !== 0 || !pixel(240,135).every(v => v === 255)) throw Error('Face or link ' + image.src);
      }
    })));
  });
  const archive = gallery.locator('a[href$=".zip"]');
  const path = await archive.getAttribute('href');
  assert.equal(path, '/assets/brand/ontopanda.zip');
  assert.equal(await archive.getAttribute('download'), 'OntoPanda.zip');
  // Chromium handles downloads outside the loopback page.route() proxy.
  // Read the candidate directly and click the actual link on unproxied HTTPS.
  const response = await page.request.get(BASE_URL + path);
  assert.equal(response.status(), 200);
  const bytes = await response.body();
  if (BASE_URL.startsWith('https:')) {
    const download = page.waitForEvent('download');
    await archive.click();
    const file = await download;
    assert.equal(file.suggestedFilename(), 'OntoPanda.zip');
    assert(bytes.equals(require('node:fs').readFileSync(await file.path())));
  }
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  for (const file of ['signature-dark.png', 'horizontal-login.svg', 'horizontal-login.png', 'symbol.svg', 'loading.svg', 'favicon.ico']) assert(bytes.includes(file));
  const svg = await page.evaluate(async () => (await fetch('/assets/brand/loading.svg')).text());
  const preview = await page.context().browser().newPage();
  await preview.setContent(svg);
  const peek = preview.locator('#panda');
  await preview.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await peek.evaluate(el => getComputedStyle(el).animationName), 'peek');
  await preview.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await peek.evaluate(el => getComputedStyle(el).animationName), 'none');
  await preview.close();
  console.log('PASS brand gallery, SVG/PNG transparency, ZIP download and reduced-motion loading');
}

async function checkLoginWorld(page) {
  const host = page.locator('.supply-world');
  const canvas = host.locator('canvas');
  const form = page.locator('.login-form');
  const candidate = BASE_URL.startsWith('http:');
  const capture = async name => {
    if (candidate) await page.screenshot({path:'/evidence/login-' + name + '.png', animations:'disabled'});
  };
  const scene = async label => {
    await host.getByRole('img', {name:label + '微缩场景'}).waitFor();
    await host.locator('canvas[data-settled="true"]').waitFor();
    assert(await canvas.evaluate(el => {
      const ctx = el.getContext('2d');
      return ctx.getImageData(el.width / 2, el.height / 2, 1, 1).data[3] > 0;
    }));
  };
  await scene('电机供货');
  const logo = host.locator('img[src$="horizontal-login.svg"]');
  await logo.evaluate(img => img.decode());
  const checkLogo = async (minWidth, neighbour) => {
    const box = await logo.boundingBox();
    assert(box.width >= minWidth && Math.abs(box.width / 4 - box.height) < 1);
    assert(box.x + box.width <= (await neighbour.boundingBox()).x);
    // Sample the outer edges and inner ears at the actual CSS display size.
    assert(await logo.evaluate(img => {
      const surface = document.createElement('canvas');
      surface.width = img.width;
      surface.height = img.height;
      const ctx = surface.getContext('2d');
      ctx.drawImage(img, 0, 0, img.width, img.height);
      const sample = (x, y) => ctx.getImageData(Math.floor(x * img.width / 960), Math.floor(y * img.height / 240), 1, 1).data;
      return sample(0,0)[3] === 0 && [74, 176].every(x => {
        const [r,g,b,a] = sample(x,46);
        const outside = sample(x,20);
        return a > 240 && b > 180 && g > 90 && r < 80 && outside[3] === 0;
      });
    }), 'Both login ears need blue centers and transparent outer edges');
  };
  await checkLogo(319, host.locator('.supply-caption'));
  const start = await form.boundingBox();
  await capture('depot');
  await host.evaluate(el => el.scrollTop = (el.scrollHeight - el.clientHeight) / 2);
  await scene('质量核验');
  await capture('inspection');
  await host.getByText('装配评审').click();
  await scene('装配评审');
  await capture('assembly');
  assert.deepEqual(await form.boundingBox(), start);
  await page.emulateMedia({reducedMotion:'reduce'});
  await host.getByText('电机供货').click();
  await scene('电机供货');
  await page.setViewportSize({width:390,height:844});
  await host.locator('.supply-nav').waitFor({state:'hidden'});
  assert(await page.locator('.login').evaluate(el => el.scrollWidth <= el.clientWidth));
  assert(await form.locator('button[type=submit]').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  await checkLogo(217, canvas);
  await capture('mobile');
  console.log('PASS login logo size, blue ear centers, transparent edges and spacing on desktop and phone');
  await page.setViewportSize({width:1366,height:848});
  await page.emulateMedia({reducedMotion:'no-preference'});
  console.log('PASS panda mark, three PLM stations, anchored form, reduced motion and mobile login');
}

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
async function checkDirectory(page, origin) {
  const routePattern = url => url.origin === origin && /^\/admin\/v1\/directory(\/|$)/.test(url.pathname);
  await page.route(routePattern, async route => {
    const req = route.request();
    const url = new URL(req.url());
    const response = await page.request.fetch('http://127.0.0.1:18512' + url.pathname + url.search, {
      method:req.method(), headers:{'Content-Type':'application/json'},data:req.postData() ?? undefined,maxRedirects:0,
    });
    console.log('Directory fixture',req.method(),response.status());
    await route.fulfill({response});
  });
  try {
    const nav=page.locator('.app-sider');
    await nav.getByText('组织',{exact:true}).first().click();
    const work=page.locator('main.ant-layout-content');
    await work.getByText('新增组织',{exact:true}).click();
    const drawer=page.locator('.ant-drawer:visible').last();
    await drawer.getByLabel('组织名称',{exact:true}).fill('测试开发部');
    await drawer.getByLabel('唯一标识',{exact:true}).fill('browser.team');
    await drawer.locator('button.ant-btn-primary').click();
    await page.locator('.ant-modal-confirm button.ant-btn-primary').click();
    await work.locator('.ant-table').getByText('测试开发部',{exact:true}).click();
    await drawer.getByText('变更记录',{exact:true}).click();
    await drawer.getByText(/新增 · 测试开发部/).waitFor();
    await drawer.locator('.ant-drawer-close').click();
    await work.getByLabel('搜索名称或标识').fill('browser.team');
    await work.locator('.ant-table').getByText('测试开发部',{exact:true}).waitFor();
    await page.setViewportSize({width:390,height:844});
    assert(await work.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.setViewportSize({width:1366,height:848});
    const saveFile=page.waitForEvent('download');
    await work.getByText('批量操作',{exact:true}).click();
    await page.getByText('导出筛选结果',{exact:true}).click();
    const download=await saveFile;
    const bytes=require('node:fs').readFileSync(await download.path());
    assert.equal(bytes.toString('ascii',0,2),'PK');
    const check = work.getByRole('row').filter({hasText:'browser.team'}).getByRole('checkbox');
    console.log('Organization selection',await check.count(),await check.isEnabled());
    await check.press('Space');
    assert(await check.isChecked());
    await work.getByText('已选 1 项',{exact:true}).click();
    await page.getByText('批量停用',{exact:true}).click();
    await drawer.getByText('执行 1 条',{exact:true}).click();
    await page.locator('.ant-modal-confirm button.ant-btn-primary').click();
    await drawer.getByText('已完成',{exact:true}).first().waitFor();
    await drawer.locator('.ant-drawer-close').click();
    await work.locator('.ant-table').getByText('已停用',{exact:true}).waitFor();
    await nav.getByText('审计中心',{exact:true}).first().click();
    await work.locator('.ant-table').getByText(/批量操作 · 切换状态/).first().waitFor();
    await work.locator('.ant-table').getByText('导出 · 1 行',{exact:true}).first().waitFor();
    console.log('PASS Excel export, batch status and audit history');
    console.log('PASS organization create, confirmation, history, search and mobile width on isolated Postgres');
  } finally {
    await page.unroute(routePattern);
  }
}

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
    assert.deepEqual(calls, ['/admin/v1/login', '/admin/v1/me', '/admin/v1/directory']);
    console.log('PASS simulated restricted profile, hidden menus and deep link denied');
  } finally {
    await page.close();
  }
}

async function check() {
  const resp = await fetch(BASE_URL + '/', {redirect: 'error'});
  assert.equal(resp.status, 200);
  assert.match(await resp.text(), /OntoPanda/);
  for (const path of ['/admin/v1/directory?resource=users', '/admin/v1/model', '/admin/v1/users', '/admin/v1/org-units', '/admin/v1/roles',
    '/admin/v1/me', '/admin/v1/perm-codes', '/admin/v1/menus', '/admin/v1/permissions', '/admin/v1/instances?id=plm&version=1', '/admin/v1/modeling', '/admin/v1/modeling/snapshot?id=plm', '/model.json', '/admin/v1/scripts']) {
    const r = await fetch(BASE_URL + path);
    console.log('Anonymous', path, r.status);
    assert([401, 403, 404].includes(r.status));
  }
  for (const path of ['agent-grants', 'directory/workbook', 'directory/change', 'modeling/draft', 'modeling/publish', 'instances/save', 'instances/connect', 'instances/disconnect']) {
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
      FONTCONFIG_PATH: '/checks', FONTCONFIG_FILE: '/checks/fonts.conf',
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
        if (route.request().method() === 'POST' && /^\/admin\/v1\/(instances|modeling|directory)\//.test(url.pathname)) {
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
    if (BASE_URL.startsWith('http:')) {
      // Inspect the real pre-React markup in isolation before normal navigation.
      const placeholder = route => route.fulfill({contentType:'application/javascript', body:''});
      await page.route('**/assets/js/*.js', placeholder);
      await page.goto(origin + '/', {waitUntil:'load'});
      await page.locator('.app-loading-spinner[src$="loading.svg"]').evaluate(img => img.decode());
      await page.screenshot({path:'/evidence/example-start.png'});
      await page.unroute('**/assets/js/*.js', placeholder);
      console.log('PASS animated preloader before React bootstrap');
    }
    await page.goto(origin + '/', {waitUntil:'domcontentloaded', timeout:90000});
    assert(await page.evaluate(() => !!crypto.subtle), 'Web Crypto is not available');
    await page.waitForURL('**/auth/login**', {waitUntil:'commit'});
    await page.getByLabel('账号', {exact:true}).waitFor();
    console.log('PASS root redirected to login');
    await checkLoginWorld(page);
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
    await require('/checks/check-agent.cjs')(page);
    assert.equal(await page.locator('.ant-tabs-tab-remove').count(), 0);
    await page.locator('.app-sider img[src*="/assets/brand/horizontal"]').evaluate(img => img.decode());
    assert.equal(await page.locator('link[rel=icon]').first().getAttribute('href'), '/assets/brand/favicon.svg');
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
    for (let attempt = 0; attempt < 40 && (await bg()) === initial; attempt++) {
      await page.waitForTimeout(50);
    }
    assert.notEqual(await bg(), initial);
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
      const loaded = page.waitForResponse(r => new URL(r.url()).pathname === '/admin/v1/directory' && new URL(r.url()).searchParams.get('resource') === path);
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
    if (BASE_URL.startsWith('http:')) await checkDirectory(page,origin);
    await sidebar.getByText('开发者', {exact:true}).click();
    await sidebar.getByText('页面模板', {exact:true}).click();
    const tab = async name => {
      console.log('Checking example', name);
      await workspace.getByRole('tab', {name,exact:true}).click();
    };
    const dialog = page.getByRole('dialog');
    await workspace.getByText('MTR-88', {exact:true}).click();
    await dialog.getByText('物料详情').waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await workspace.locator('.ant-pagination-next').click();
    await workspace.getByText('FAN-89', {exact:true}).waitFor();
    await workspace.getByText('批量删除').click();
    await page.getByText('请先选择物料', {exact:true}).waitFor();
    await workspace.getByText('新增物料').click();
    await dialog.getByText('保存物料').click();
    await dialog.getByText('请输入物料编码').waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await tab('左树右表');
    await workspace.locator('.ant-tree').getByText('电机', {exact:true}).click();
    await workspace.getByText('供货清单 · 8 条').waitFor();
    if (BASE_URL.startsWith('http:')) await workspace.screenshot({path:'/evidence/example-tree.png', animations:'disabled'});
    await workspace.getByPlaceholder('搜索名称或标识').fill('MTR-93');
    await workspace.getByText('供货清单 · 1 条').waitFor();
    const onlyRow = workspace.getByRole('row').filter({hasText:'MTR-93'});
    await onlyRow.locator('.ant-checkbox-wrapper').first().click();
    await workspace.getByRole('button', {name:/批量删除.*1/}).click();
    await dialog.getByText('确认删除').click();
    await workspace.getByText('没有匹配的物料').waitFor();
    await tab('主从详情');
    await workspace.getByRole('button',{name:'FAN-88'}).click();
    await workspace.locator('.ant-descriptions').getByText('FAN-88').waitFor();
    await tab('分步表单');
    await workspace.getByText('下一步').click();
    await workspace.getByText('请选择到货日期').waitFor();
    await tab('布局规范');
    console.log('PASS paginated list, drawer, tree filter, delete confirmation, split details and steps');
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
    await tab('选择与标签');
    await workspace.getByRole('switch', {name:'启用跟踪'}).click();
    await workspace.getByText('跟踪暂停').waitFor();
    if (BASE_URL.startsWith('http:')) {
      await page.locator('.ant-message-notice:visible').first().waitFor({state:'hidden'});
      await workspace.screenshot({path:'/evidence/example-controls.png', animations:'disabled'});
    }
    await workspace.locator('#example-part').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('FAN');
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content:visible').filter({hasText:'FAN-88'}).first().click();
    await workspace.locator('.ant-typography').filter({hasText:'FAN-88'}).first().waitFor();
    await workspace.locator('#example-teams').focus();
    await page.keyboard.press('ArrowDown');
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content:visible').filter({hasText:'仓储'}).first().click();
    await page.keyboard.press('Escape');
    await workspace.locator('.ant-tag').filter({hasText:'仓储'}).first().waitFor();
    await tab('日期与输入');
    await workspace.locator('.ant-picker:visible input').first().click();
    await page.locator('.ant-picker-dropdown:visible .ant-picker-cell-today').first().click();
    await tab('反馈与状态');
    await workspace.getByText('错误提示').click();
    await workspace.getByText('保存失败，物料编码已存在').waitFor();
    await workspace.getByText('警告提示').click();
    await workspace.getByText('供货资质待复核，请先补齐资料').waitFor();
    await workspace.getByText('成功提示').click();
    await workspace.getByText('供货记录已保存').waitFor();
    console.log('PASS searchable select, multiple selection, tags, switch, date picker and feedback');
    await sidebar.getByText('Markdown 编辑器', {exact:true}).click();
    const source = workspace.getByLabel('Markdown 源码');
    await source.waitFor();
    await workspace.getByText('分栏编辑',{exact:true}).click();
    assert.equal(await workspace.locator('.md-preview [aria-label="已完成"]').count(), 1);
    assert.equal(await workspace.locator('.md-preview [aria-label="未完成"]').count(), 2);
    if (BASE_URL.startsWith('http:')) {
      await page.locator('.ant-message-notice:visible').first().waitFor({state:'hidden'});
      await workspace.screenshot({path:'/evidence/example-editor.png', animations:'disabled'});
    }
    await source.fill('## 供货记录');
    await workspace.locator('.md-preview h2').filter({hasText:'供货记录'}).waitFor();
    await workspace.getByText('编写',{exact:true}).click();
    await source.fill('复核中');
    await source.selectText();
    await workspace.getByRole('button',{name:'加粗',exact:true}).click();
    assert.equal(await source.inputValue(),'**复核中**');
    await workspace.getByText('预览',{exact:true}).click();
    await workspace.locator('.md-preview strong').filter({hasText:'复核中'}).waitFor();
    const saved = page.waitForEvent('download');
    await workspace.getByText('下载 .md', {exact:true}).click();
    const download = await saved;
    assert.equal(require('node:fs').readFileSync(await download.path(), 'utf8'), '**复核中**');
    console.log('PASS Markdown split preview, compact note, reading and file content');
    await sidebar.getByText('品牌设计', {exact:true}).click();
    await page.waitForURL('**/developer/brand');
    await checkBrand(page, workspace);
    await sidebar.getByText('图标库', {exact:true}).click();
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
  console.error(err.name, err.message.split('\n')[0].slice(0,180), err.stack.split('\n').find(s => s.includes('browser.cjs:') || s.includes('check-agent.cjs:')));
  process.exitCode = 1;
});
