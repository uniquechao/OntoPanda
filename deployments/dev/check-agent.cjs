const assert = require('node:assert/strict');
const {spawn, spawnSync} = require('node:child_process');
const {once} = require('node:events');
const {BASE_URL} = process.env;
const cli = '/cli/ontocli';
const file = '/tmp/ontocli-test/session';
const child = '/tmp/ontocli-agent/session';
const scope = 'directory.users.read';
const client = 'acceptance-'+Date.now();
function run(path, args, expected=0) {
  const p = spawnSync(cli, [...args, '--json'], {
    env:{ONTO_TOKEN_FILE:path}, encoding:'utf8', timeout:20000,
  });
  assert.equal(p.status, expected, 'CLI '+args[0]+' '+args[1]+' status '+p.status);
  assert(!p.stdout.includes('op1_') && !p.stderr.includes('op1_'));
  const result = JSON.parse(p.stdout);
  assert.equal(result.ok, expected===0);
  return result.data;
}

module.exports = async function checkAgent(page) {
  const publicURL = BASE_URL.startsWith('https:');
  const anon = await fetch(BASE_URL+'/agent/v1/me');
  assert.equal(anon.status,401);
  let code, secret, login, complete;
  if (publicURL) {
    login = spawn(cli,['auth','login','--device','--client',client,'--ttl','3m','--output-file',file],{env:{HOME:'/tmp'}});
    complete = once(login,'exit');
    const [chunk] = await once(login.stderr,'data');
    const match = chunk.toString().match(/[A-Z2-7]{5}-[A-Z2-7]{5}/);
    assert(match,'CLI must show a device code');
    code = match[0];
  } else {
    const resp = await fetch(BASE_URL+'/agent/v1/auth/device',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client,ttl:180,scope})});
    assert.equal(resp.status,200);
    const challenge = await resp.json();
    code = challenge.userCode;
    secret = challenge.deviceCode;
  }
  await page.getByRole('button',{name:'Agent 授权',exact:true}).click();
  const drawer = page.locator('.ant-drawer:visible').last();
  await drawer.getByPlaceholder('输入设备码').fill(code);
  await drawer.getByText('核对设备',{exact:true}).click();
  await drawer.getByText(client,{exact:true}).waitFor();
  const waitDecision = action => page.waitForResponse(response =>
    response.url().endsWith('/admin/v1/agent-grants') &&
    response.request().method()==='POST' && response.request().postDataJSON()?.action===action);
  const approved = waitDecision('approve');
  await drawer.getByText('确认授权',{exact:true}).click();
  assert.equal((await approved).status(),200,'workbench approval');
  const row = drawer.locator('.ant-table-tbody > tr.ant-table-row').filter({hasText:client});
  await row.waitFor();
  let bearer;
  if (publicURL) {
    const [status] = await complete;
    assert.equal(status,0,'login failed');
    assert.equal(run(file,['auth','whoami']).client,client);
    run(file,['auth','delegate','--output-file',child]);
    assert.equal(run(child,['capabilities']).tools.length,1);
    assert.equal(run(child,['schema','directory.searchUsers']).scope,scope);
    const data = run(child,['users','list','--limit','1']);
    assert(data.nextCursor);
    assert.deepEqual(Object.keys(data.items[0]).sort(),['id','name']);
    assert.equal(run(child,['users','list','--cursor',data.nextCursor,'--limit','1']).items.length,1);
    run(child,['auth','delegate','--output-file','/tmp/ontocli-agent/forbidden'],4);
  } else {
    const resp = await fetch(BASE_URL+'/agent/v1/auth/token',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({deviceCode:secret})});
    assert.equal(resp.status,200,'candidate exchange HTTP '+resp.status);
    bearer = (await resp.json()).accessToken;
    const me = await fetch(BASE_URL+'/agent/v1/me',{headers:{authorization:'Bearer '+bearer}});
    assert.equal(me.status,200,'candidate profile HTTP '+me.status);
  }
  await row.getByRole('button').click();
  const revoked = waitDecision('revoke');
  await page.locator('.ant-popconfirm .ant-btn-primary').click();
  assert.equal((await revoked).status(),200,'workbench revocation');
  await row.waitFor({state:'detached'});
  console.log('PASS revoked grant removed from workbench list');
  if (publicURL) {
    run(child,['users','list'],3);
    run(file,['auth','status'],3);
  } else {
    const me = await fetch(BASE_URL+'/agent/v1/me',{headers:{authorization:'Bearer '+bearer}});
    assert.equal(me.status,401,'revoked profile HTTP '+me.status);
  }
  await drawer.locator('.ant-drawer-close').click();
  await page.getByPlaceholder('输入设备码').waitFor({state:'hidden'});
  console.log('PASS Agent consent, independent authorization and revocation', publicURL?'ontocli over HTTPS':'candidate API');
};
