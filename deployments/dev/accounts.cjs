// Run only on the designated development cluster, on explicit operator request.
const { randomBytes, randomUUID, publicEncrypt, createCipheriv } = require('node:crypto');
const assert = require('node:assert/strict');
const {BASE_URL, LOGIN_KEY, ONTOPANDA_ADMIN_PASSWORD} = process.env;
assert.match(BASE_URL,/^http:\/\/onto-\d{8}-\d{6}-[a-f0-9]+$/);
function envelope(value) {
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const aes = createCipheriv('aes-256-gcm',key,nonce);
  const encrypted = Buffer.concat([aes.update(value,'utf8'),aes.final(),aes.getAuthTag()]);
  const wrapped = publicEncrypt({key:Buffer.from(LOGIN_KEY,'base64'),type:'spki',format:'der',oaepHash:'sha256'},key);
  return 'rsa-v1:' + [wrapped,nonce,encrypted].map(x=>x.toString('base64')).join(':');
}

async function request(path, token, payload) {
  const res = await fetch(BASE_URL+'/admin/v1/'+path,{
    method:payload?'POST':'GET', redirect:'error',
    headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    body:payload?JSON.stringify(payload):undefined,
  });
  if (!res.headers.get("content-type")?.includes("application/json")) throw Error(path.split("?")[0]+" HTTP "+res.status);
  const data = await res.json();
  if (!res.ok) throw Error(path+' '+res.status+' '+data.reason+(data.reason==='DIRECTORY_CONFLICT'?' '+data.message:''));
  return data;
}
async function login(username,password) {
  const response = await request('login',null,{grant_type:'password',client_type:'admin',username,password:envelope(password)});
  const token = response.access_token || response.accessToken;
  assert(token);
  return token;
}

async function provision() {
  const admin = await login('admin',ONTOPANDA_ADMIN_PASSWORD);
  try {
    async function find(resource,code) {
      const page = await request('directory?resource='+resource+'&search='+encodeURIComponent(code),admin);
      return page.items?.find(x=>x.code===code);
    }
    async function ensure(resource,item,password) {
      const existing = await find(resource,item.code);
      if (existing) {
        assert.equal(existing.name,item.name);
        for (const k of ['scope','units','roles','permissions']) {
          if (item[k]) assert.deepEqual(existing[k],item[k]);
        }
        return existing.id;
      }
      const body={resource,item,action:'create',requestId:randomUUID(),password:password?envelope(password):undefined};
      const {revision} = await request('directory/change',admin,{...body,preview:true});
      const {id} = await request('directory/change',admin,{...body,expected:revision});
      assert(id);
      console.log('Created',resource,item.code);
      return id;
    }
    const list = await request('directory?resource=permissions',admin);
    const group = list.options.find(x=>x.kind==='groups'&&x.name==='系统管理');
    const access = list.items.find(x=>x.code==='sys:access_backend');
    const read = await ensure('permissions',{code:'directory:users:read',name:'通讯录查询',parent:group.id});
    const edit = await ensure('permissions',{code:'directory:users:edit',name:'成员姓名维护',parent:group.id});
    const rd = await ensure('org-units',{code:'demo.rd',name:'研发组（验收）',kind:'TEAM'});
    const qa = await ensure('org-units',{code:'demo.qa',name:'质量组（验收）',kind:'TEAM'});
    const roles = {};
    for (const [code,name,scope,grants] of [
      ['basic','普通成员','SELF',[]],['team','本组查看员','UNIT_ONLY',[read]],
      ['reader','全域查看员','ALL',[read]],['editor','本组资料维护员','UNIT_ONLY',[edit]],
    ]) roles[code]=await ensure('roles',{code:'demo.'+code,name:name+'（验收）',scope,permissions:[access.id,...grants]});
    const users=[
      ['member','普通成员',rd,['basic']],['team','研发查看员',rd,['team']],
      ['reader','跨组查看员',qa,['reader']],['editor','研发维护员',rd,['reader','editor']],
    ];
    for (const [code,name,unit,keys] of users) {
      const password = process.env['DEMO_'+code.toUpperCase()];
      assert(password);
      await ensure('users',{code:'demo.'+code,name:name+'（验收）',units:[unit],roles:keys.map(k=>roles[k])},password);
    }
    for (const [code] of users) {
      const token=await login('demo.'+code,process.env['DEMO_'+code.toUpperCase()]);
      try {
        const me=await request('me',token);
        assert.equal(me.username,'demo.'+code);
        const meta=await request('directory?resource=access',token);
        assert.deepEqual(meta.actions??[],code==='member'?[]:['users']);
        if (code!=='member') {
          const page=await request('directory?resource=users&search=demo.',token);
          assert.equal(page.total,code==='team'?3:4);
          assert(page.items.every(x=>!x.email&&!x.mobile&&!x.roles?.length));
          if (code==='editor') {
            assert(page.items.find(x=>x.code==='demo.reader').locked);
            assert(!page.items.find(x=>x.code==='demo.member').locked);
          }
        }
        console.log('Verified demo.'+code+' profile, visibility and scope');
      } finally {await request('logout',token,{});}
      console.log('Verified logout demo.'+code);
    }
  } finally {await request('logout',admin,{});}
}
module.exports = {login,request};
if (require.main === module) provision().catch(e=>{console.error(e.message.slice(0,140));process.exitCode=1;});
