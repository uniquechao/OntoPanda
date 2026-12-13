import BrandLoading from '@/components/BrandLoading';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Drawer, Flex, Form, Input, List, Modal, Select, Space, Spin, Tag, Typography, message } from 'antd';
import { HistoryOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import type { ModelInfo, ModelSnapshot, Version } from '../../../generated/modeling/service/v1';
import { ApiError, modelingClient } from './api';
import GraphEditor from './GraphEditor';
import { editable, keyRules, nameRules, projectTemplate } from './graph';
import type { Graph } from './graph';

type Draft = Graph & {
  id: string; title: string; revision: number; published: number;
  pending: boolean; version: number; history: Version[];
};

function decode(snapshot: ModelSnapshot, version = 0): Draft {
  const info = snapshot.info;
  if (!info?.id || !snapshot.document || !info.title || !info.revision) throw new Error('模型读取失败');
  return {
    id: info.id, title: info.title, revision: info.revision,
    published: info.published ?? 0, pending: !!info.dirty,
    history: snapshot.history ?? [], version, ...editable(snapshot.document),
  };
}

function failure(err: unknown) {
  if (err instanceof ApiError) {
    if (err.status === 401) return '登录已过期，请重新登录';
    if (err.status === 409) return '模型已存在或草稿已被其他人更新。请保留你的修改记录，再重新加载。';
    return err.message;
  }
  return '无法读取模型，请稍后重试';
}

export default function Modeling({ token, dirty, setDirty }: {
  token: string; dirty: boolean; setDirty: (dirty: boolean) => void;
}) {
  const client = useMemo(() => modelingClient(token), [token]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [panel, open] = useState<'create' | 'publish' | 'history'>();
  const [modal, dialogs] = Modal.useModal();
  const [toast, messages] = message.useMessage();

  useEffect(() => {
    let active = true;
    Promise.all([client.ListModels({}), client.ReadModel({ id: 'plm', version: 0 })]).then(([list, snapshot]) => {
      if (!active) return;
      setDraft(decode(snapshot));
      setModels(list.items ?? []);
    }).catch(err => {
      if (active) setError(failure(err));
    })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [client]);

  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function guard(action: () => void) {
    if (!dirty) return action();
    modal.confirm({ title: '丢弃未保存的修改？', okText: '丢弃修改', cancelText: '继续编辑', onOk: action });
  }
  async function run(action: () => Promise<ModelSnapshot>, version = 0, success = '') {
    setBusy(true);
    setError('');
    try {
      const snapshot = await action();
      const next = decode(snapshot, version);
      setDraft(next);
      if (!version && snapshot.info) {
        const info = snapshot.info;
        setModels(items => items.some(m => m.id === info.id)
          ? items.map(m => m.id === info.id ? info : m) : [...items, info]);
      }
      setDirty(false);
      if (success) void toast.success(success);
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(false);
    }
  }
  function load(id: string, version = 0) {
    open(undefined);
    guard(() => void run(() => client.ReadModel({ id, version }), version));
  }
  function create({ id, title, template }: { id: string; title: string; template?: string }) {
    open(undefined);
    guard(() => {
      setDraft({ id, title, ...(template === 'project' ? projectTemplate : { types: [], links: [] }), revision: 0, published: 0, pending: false, version: 0, history: [] });
      setDirty(true);
      setError('');
    });
  }
  if (!draft) return busy ? <BrandLoading /> : <Alert type="error" showIcon title={error} />;
  const { id, revision, title, types, links, published, version, history } = draft;
  const readOnly = version > 0;
  function edit(change: Partial<Graph & { title: string }>) {
    setDraft(current => current && { ...current, ...change });
    setDirty(true);
    setError('');
  }
  return <Spin spinning={busy}>
    {dialogs}{messages}
    <Card>
      <Flex justify="space-between" gap={12} wrap>
        <Space wrap>
          <Select aria-label="选择模型" style={{ width: 230 }} value={id} onChange={value => load(value)}
            options={models.map(m => ({ value: m.id, label: m.title + ' · ' + m.id }))} />
          <Button icon={<PlusOutlined />} onClick={() => open('create')}>新建模型</Button>
          <Button icon={<ReloadOutlined />} disabled={!revision} onClick={() => load(id)}>重新加载</Button>
        </Space>
        <Space wrap>
          <Button icon={<HistoryOutlined />} onClick={() => open('history')}>版本历史</Button>
          {readOnly ? <Button type="primary" onClick={() => load(id)}>返回草稿</Button> : <>
            <Button icon={<SaveOutlined />} disabled={!dirty || !types.length || !title.trim() || busy}
              onClick={() => void run(() => client.SaveDraft({ id, revision, title, types, links }), 0, '草稿已保存')}>保存草稿</Button>
            <Button type="primary" disabled={dirty || !draft.pending || busy} onClick={() => open('publish')}>发布版本</Button>
          </>}
        </Space>
      </Flex>
      <Space wrap style={{ marginBlock: 22 }}>
        <Input aria-label="模型名称" maxLength={80} readOnly={readOnly} value={title} onChange={e => edit({ title: e.target.value })} />
        <Typography.Text code>{id}</Typography.Text>
        <Tag color={readOnly ? 'blue' : dirty || draft.pending ? 'gold' : 'green'}>
          {readOnly ? '只读 · v' + version : dirty ? '未保存' : draft.pending ? '草稿待发布' : '与已发布版本一致'}
        </Tag>
        <Typography.Text type="secondary">{published ? '最新发布 v' + published : '尚未发布'} · 修订 {revision}</Typography.Text>
      </Space>
      {error && <Alert type="error" showIcon title={error} />}
      {!readOnly && id === 'plm' && <Alert type="info" showIcon title="内置对象、属性和关系受领域规则保护。可扩展模型，发布后更新本体模型页。" />}
      {!types.length && <Alert type="info" showIcon title="先添加一个对象类型，即可保存草稿。" />}
      <GraphEditor key={id + ':' + revision + ':' + version} graph={{ types, links }} readOnly={readOnly} update={edit} />
    </Card>
    {panel === 'create' && <Modal open title="新建模型" onCancel={() => open(undefined)} okText="开始建模" okButtonProps={{ form: 'new-model', htmlType: 'submit' }}>
      <Form id="new-model" layout="vertical" initialValues={{ template: 'blank' }} onFinish={create}>
        <Form.Item name="template" label="起始模板">
          <Select options={[{ value: 'blank', label: '空白模型' }, { value: 'project', label: '项目协作 · 项目、任务、会议、产品资料' }]} />
        </Form.Item>
        <Form.Item name="title" label="模型名称" rules={nameRules}><Input maxLength={80} /></Form.Item>
        <Form.Item name="id" label="模型标识" extra="保存后不可更改" rules={[...keyRules, {
          validator: async (_, value) => {
            if (models.some(m => m.id === value)) throw new Error('模型标识已存在');
          },
        }]}><Input /></Form.Item>
      </Form>
    </Modal>}
    {panel === 'publish' && <Modal open title={'发布 ' + title + ' · v' + (published + 1)} onCancel={() => open(undefined)}
      okText="确认发布" okButtonProps={{ form: 'publish-model', htmlType: 'submit' }}>
      <Typography.Paragraph>将生成只读版本，包含 {types.length} 个对象类型和 {links.length} 条关系。</Typography.Paragraph>
      <Form id="publish-model" layout="vertical" onFinish={({ note }: { note: string }) => {
        open(undefined);
        void run(() => client.Publish({ id, revision, note }), 0, '版本已发布');
      }}>
        <Form.Item name="note" label="发布说明" rules={[{ required: true, whitespace: true, message: '请填写发布说明' }]}>
          <Input.TextArea maxLength={300} showCount rows={4} />
        </Form.Item>
      </Form>
    </Modal>}
    <Drawer open={panel === 'history'} title="版本历史" onClose={() => open(undefined)}>
      <List dataSource={history} locale={{ emptyText: '暂无已发布版本' }} renderItem={item => <List.Item>
        <Space orientation="vertical">
          <Space><Tag color="cyan">v{item.number}</Tag>{item.author}
            <Button type="link" onClick={() => load(id, item.number)}>查看版本</Button>
          </Space>
          <Typography.Text type="secondary">{item.time && new Date(item.time).toLocaleString()}</Typography.Text>
          <Typography.Text>{item.note}</Typography.Text>
          <Typography.Text copyable={{ text: item.digest }} code>SHA-256 {item.digest?.slice(0, 12)}…</Typography.Text>
        </Space>
      </List.Item>} />
    </Drawer>
  </Spin>;
}
