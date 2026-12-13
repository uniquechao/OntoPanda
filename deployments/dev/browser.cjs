const assert = require('node:assert/strict');
const chromium = require('@sparticuz/chromium');
const playwright = require('playwright-core');
const { BASE_URL, ONTOPANDA_ADMIN_PASSWORD } = process.env;

async function check() {
  const resp = await fetch(BASE_URL + '/', {redirect: 'error'});
  assert.equal(resp.status, 200);
  assert.match(await resp.text(), /OntoPanda/);
  for (const path of ['/admin/v1/model', '/admin/v1/users', '/admin/v1/org-units', '/admin/v1/roles',
    '/admin/v1/me', '/model.json', '/admin/v1/scripts']) {
    const r = await fetch(BASE_URL + path);
    console.log('Anonymous', path, r.status);
    assert([401, 403, 404].includes(r.status));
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
      const probe = await page.goto('https://onto.panda.chaoa.xyz/healthz', {timeout: 30000});
      assert.equal(probe.status(), 200);
      console.log('PASS HTTPS certificate and health endpoint');
    }
    let origin = BASE_URL;
    if (BASE_URL.startsWith('http:')) {
      // Chromium enables Web Crypto on loopback. Forward every request to the actual candidate.
      origin = 'http://127.0.0.1';
      await page.route(origin + '/**', async route => {
        const url = new URL(route.request().url());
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
