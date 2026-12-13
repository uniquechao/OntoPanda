// Use the four existing synthetic accounts. Never provision users or print credentials.
const assert = require('node:assert/strict');
const {login,request} = require('./accounts.cjs');
const {BASE_URL} = process.env;
async function agent(path, data, token, expected=200) {
  const r = await fetch(BASE_URL+'/agent/v1/'+path, {
    method:data?'POST':'GET',redirect:'error',
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:data?JSON.stringify(data):undefined,
  });
  assert.equal(r.status,expected,path+' status '+r.status);
  return r.json();
}
async function check(role) {
  const token=await login('demo.'+role,process.env['DEMO_'+role.toUpperCase()]);
  let grantId;
  try {
    const challenge=await agent('auth/device',{client:'acceptance-'+role,ttl:90,scope:'directory.users.read'});
    const code=challenge.userCode;
    const inspect=await request('agent-grants',token,{action:'inspect',code});
    grantId=inspect.grants[0].id;
    const approve=()=>request('agent-grants',token,{action:'approve',code,grantId});
    if (role==='member') {
      await assert.rejects(approve,/403/);
      await request('agent-grants',token,{action:'reject',code,grantId});
      grantId=null;
      await agent('auth/token',{deviceCode:challenge.deviceCode},null,403);
    } else {
      const web=await request('directory?resource=users&size=100',token);
      await approve();
      const access=(await agent('auth/token',{deviceCode:challenge.deviceCode})).accessToken;
      const child=(await agent('auth/delegate',{scope:'directory.users.read',ttl:30},access)).accessToken;
      const result=await agent('tools/directory.searchUsers/invoke',{limit:100},child);
      assert.deepEqual(result.items.map(i=>i.id).sort(),web.items.map(i=>i.id).sort());
      assert(result.items.every(i=>Object.keys(i).sort().join(',')==='id,name'));
      await agent('auth/delegate',{scope:'directory.users.read',ttl:60},child,403);
      await request('agent-grants',token,{action:'revoke',grantId});
      grantId=null;
      await agent('me',null,access,401);
      await agent('me',null,child,401);
    }
    console.log('PASS demo.'+role+' grant, projection and revocation');
  } finally {
    if (grantId) await request('agent-grants',token,{action:'revoke',grantId}).catch(()=>{});
    await request('logout',token,{});
  }
}
(async()=>{
  for (const role of ['member','team','reader','editor']) {
    await check(role);
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
})().catch(e=>{console.error(e.message.slice(0,100));process.exitCode=1;});
