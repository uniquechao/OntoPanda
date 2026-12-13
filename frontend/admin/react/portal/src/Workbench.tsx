import { useEffect, useState } from 'react';
import { Alert, Button, Card, Drawer, Form, Input, List, Menu, Modal, Space, Table, Tag, Typography } from 'antd';
import { NodeIndexOutlined, ApartmentOutlined, AppstoreOutlined, ClusterOutlined, LogoutOutlined, ReloadOutlined, SafetyCertificateOutlined, SearchOutlined, TeamOutlined } from '@ant-design/icons';
import Instances from './Instances';
import Modeling from './Modeling';
import { ApiError, modelingClient, request, signIn } from './api';
import type { Credentials, Model, RecordData } from './api';

type Session = Awaited<ReturnType<typeof signIn>>;
function Brand() {
  return <div className="brand"><ClusterOutlined />OntoPanda</div>;
}

function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [captcha, setCaptcha] = useState<{ captchaId: string; imageBase64: string }>();
  async function refresh() {
    try {
      setCaptcha(await request('captcha'));
    } catch {
      setError('验证码加载失败，请重新登录');
    }
  }
  async function submit(values: Credentials) {
    setError('');
    setBusy(true);
    try {
      onLogin(await signIn(values, captcha?.captchaId ?? ''));
    } catch (cause) {
      const required = cause instanceof ApiError && cause.reason === 'CAPTCHA_REQUIRED';
      setError(required ? '请填写验证码' : '登录失败，请检查账号、密码和租户编号');
      if (required || captcha) await refresh();
    } finally {
      setBusy(false);
    }
  }
  return <main className="login">
    <aside>
      <Brand />
      <div className="cover">
        <svg viewBox="0 0 560 335" role="img" aria-label="关联的企业知识对象">
          <g stroke="#5fbbae" strokeWidth="1.2" fill="none">
            <path d="M50 187 165 60 291 171 421 48 501 202 353 288 149 260Z M50 187 291 171 353 288 165 60 421 48 291 171 501 202 M149 260 291 171"/>
            <ellipse cx="290" cy="171" rx="268" ry="105" transform="rotate(-20 290 171)" opacity=".5" strokeDasharray="3 7"/>
            <circle cx="291" cy="171" r="63" opacity=".6"/><circle cx="291" cy="171" r="88" opacity=".25"/>
          </g>
          {[[50,187,8],[165,60,18],[421,48,10],[501,202,16],[353,288,12],[149,260,8],[291,171,35]].map(([x,y,r]) =>
            <g key={x}><circle cx={x} cy={y} r={r + 6} fill="#77dfc8" opacity=".15"/><circle cx={x} cy={y} r={r} fill="#9ce8d2"/><circle cx={x} cy={y} r={r * .47} fill="#12544f"/></g>)}
        </svg>
        <h1>企业本体中台</h1><p>从产品、物料到变更，沿关系追溯业务知识。</p>
      </div>
      <span className="caption">ONTOPANDA  /  KNOWLEDGE WORKSPACE</span>
    </aside>
    <section><div className="login-form">
      <Typography.Title level={2}>登录工作台</Typography.Title>
      <Typography.Paragraph type="secondary">使用企业账号访问组织与本体模型</Typography.Paragraph>
      <Form layout="vertical" onFinish={submit} requiredMark={false} size="large">
        <Form.Item name="tenant_code" label="租户编号"><Input placeholder="平台账号可留空" autoComplete="organization" /></Form.Item>
        <Form.Item name="username" label="账号" rules={[{ required: true, whitespace: true, message: '请输入账号' }]}>
          <Input placeholder="请输入账号" autoComplete="username" />
        </Form.Item>
        <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
          <Input.Password placeholder="请输入密码" autoComplete="current-password" />
        </Form.Item>
        {captcha && <Space><Form.Item name="captcha" label="验证码" rules={[{ required: true }]}>
          <Input autoComplete="off" /></Form.Item>
          <Button aria-label="更换验证码" onClick={refresh}><img alt="验证码" height="32" src={captcha.imageBase64}/></Button></Space>}
        {error && <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} />}
        <Button block type="primary" htmlType="submit" loading={busy}>登录</Button>
      </Form>
    </div></section>
  </main>;
}

const pages = [
  { key: 'model', label: '本体模型', icon: <AppstoreOutlined /> },
  { key: 'studio', label: '建模中心', icon: <ClusterOutlined /> },
  { key: 'instances', label: '实例中心', icon: <NodeIndexOutlined /> },
  { key: 'users', label: '用户', icon: <TeamOutlined /> },
  { key: 'org-units', label: '组织', icon: <ApartmentOutlined /> },
  { key: 'roles', label: '角色', icon: <SafetyCertificateOutlined /> },
];

function Workspace({ session, exit }: { session: Session; exit: () => void }) {
  const [modal, context] = Modal.useModal();
  const [dirty, setDirty] = useState(false);
  function leave(action: () => void) {
    if (!dirty) return action();
    modal.confirm({
      title: '丢弃未保存的修改？', okText: '丢弃修改', cancelText: '继续编辑',
      onOk: () => {
        setDirty(false);
        action();
      },
    });
  }
  const [page, setPage] = useState('model');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [version, reload] = useState(0);
  const [result, setResult] = useState<{ rows?: RecordData[]; model?: Model; message?: string }>({});
  useEffect(() => {
    let active = true;
    async function load() {
      if (page === 'studio' || page === 'instances') return;
      if (page === 'model') {
        const snapshot = await modelingClient(session.token).Current({});
        const model = JSON.parse(snapshot.document ?? '') as Model;
        const rows = Object.entries(model.types).map(([id, data]) => ({ id, name: data.name }));
        if (active) setResult({ model, rows });
      } else {
        const data = await request<{ items?: RecordData[] }>(page + '?page=1&pageSize=100', session.token);
        if (active) setResult({ rows: data.items ?? [] });
      }
    }
    load().catch((cause) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) exit();
      else setResult({ message: cause instanceof ApiError ? cause.message : '数据加载失败' });
    });
    return () => {
      active = false;
    };
  }, [page, session, exit, version]);
  function open(key: string) {
    setPage(key);
    setSelected('');
    setQuery('');
    setResult({});
    reload(v => v + 1);
  }
  const model = result.model;
  const title = pages.find(item => item.key === page)?.label;
  const rows = result.rows?.filter(r => [r.name, r.username, r.realname, r.id, r.code].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const links = Object.entries(model?.links ?? {}).filter(([, l]) => l.from === selected || l.to === selected);
  return <div className="work">{context}
    <header><Brand /><Space>{session.user.realname ?? session.user.username}
      <Button type="text" icon={<LogoutOutlined />} onClick={() => leave(async () => {
        try {
          await request('logout', session.token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        } finally {
          exit();
        }
      })}>退出</Button>
    </Space></header>
    <Menu mode="horizontal" selectedKeys={[page]} items={pages} onClick={({ key }) => key !== page && leave(() => open(key))} />
    <main>
      <Typography.Title level={2}>{title}</Typography.Title>
      {page === 'studio' ? <Modeling token={session.token} dirty={dirty} setDirty={setDirty} /> :
        page === 'instances' ? <Instances token={session.token} studio={() => open('studio')} /> :
      <Card title={model ? <Space wrap>{model.title ?? 'PLM 工程变更'}<Tag color="cyan">版本 {model.version}</Tag><Tag>{model.status === 'published' ? '已发布' : '内置示例'}</Tag></Space> : title}>
        <Space wrap style={{ marginBottom: 20 }}>
          <Input prefix={<SearchOutlined />} placeholder="搜索名称或标识" allowClear value={query} onChange={e => setQuery(e.target.value)} />
          <Button icon={<ReloadOutlined />} onClick={() => open(page)}>刷新</Button>
        </Space>
        {result.message ? <Alert type="error" title={result.message} /> :
          <Table<RecordData> rowKey="id" loading={!result.rows} dataSource={rows} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 540 }}
            columns={model ? [
              { title: '对象类型', dataIndex: 'name', render: (name, row) => <Button type="link" onClick={() => setSelected(row.id)}>{name}</Button> },
              { title: '标识', dataIndex: 'id' },
              { title: '属性数', render: (_, row) => Object.keys(model.types[row.id].fields).length },
              { title: '关联关系', render: (_, row) => Object.values(model.links).filter(l => l.from === row.id || l.to === row.id).length },
            ] : [
              { title: '名称', render: (_, row) => row.realname ?? row.name ?? row.username },
              { title: '账号或编码', render: (_, row) => row.username ?? row.code ?? '—' },
              { title: '状态', dataIndex: 'status', render: status => <Tag>{status ?? '—'}</Tag> },
            ]} />}
      </Card>}
      <Drawer title={model?.types[selected]?.name} open={Boolean(selected)} onClose={() => setSelected('')}>
        <Typography.Title level={5}>属性</Typography.Title>
        <List dataSource={Object.entries(model?.types[selected]?.fields ?? {})} renderItem={([k,v]) =>
          <List.Item extra={<Tag>{v}</Tag>}><Typography.Text code>{k}</Typography.Text></List.Item>} />
        <Typography.Title level={5}>关联关系</Typography.Title>
        <List dataSource={links} renderItem={([k,v]) => <List.Item>
          <List.Item.Meta title={k} description={model?.types[v.from].name + ' → ' + model?.types[v.to].name} />
        </List.Item>} />
      </Drawer>
    </main>
  </div>;
}

export default function Workbench() {
  const [session, setSession] = useState<Session>();
  return session ? <Workspace session={session} exit={() => setSession(undefined)} /> : <Login onLogin={setSession} />;
}
