import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Col, Empty, Flex, Input, Row, Select, Space, Spin, Table, Tag, Typography, message } from 'antd';
import { EditOutlined, LinkOutlined, PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import type { Connection, Instance, InstanceView, ModelInfo } from '../../../generated/modeling/service/v1';
import { ApiError, modelingClient } from './api';
import type { Model } from './api';
import InstanceForm from './InstanceForm';
import type { Editor } from './InstanceForm';
import Neighborhood from './Neighborhood';

function failure(err: unknown) {
  if (err instanceof ApiError) return err.status === 401 ? '登录已过期，请重新登录' : err.message;
  return '无法读取实例，请重新加载';
}

export default function Instances({ token, studio }: { token: string; studio: () => void }) {
  const client = useMemo(() => modelingClient(token), [token]);
  const [models, list] = useState<ModelInfo[]>([]);
  const [data, show] = useState<InstanceView>();
  const [id, choose] = useState('');
  const [focus, select] = useState('');
  const [busy, wait] = useState(true);
  const [error, report] = useState('');
  const [query, search] = useState('');
  const [kind, filter] = useState<string>();
  const [editor, edit] = useState<Editor>();
  const [toast, messages] = message.useMessage();

  useEffect(() => {
    let active = true;
    async function load() {
      const available = ((await client.ListModels({})).items ?? []).filter(m => m.published);
      if (!active) return;
      list(available);
      const first = available[0];
      if (!first) return;
      const graph = await client.InstanceGraph({ id: first.id, version: first.published, focus: '' });
      if (active) {
        choose(first.id ?? '');
        show(graph);
      }
    }
    load().catch(e => {
      if (active) report(failure(e));
    })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [client]);

  const model = useMemo(() => data?.document ? JSON.parse(data.document) as Model : undefined, [data]);
  const info = models.find(m => m.id === id);
  const nodes = data?.nodes ?? [];
  const edges = data?.edges ?? [];
  const visible = nodes.filter(n => (!kind || kind === n.kind) &&
    [n.title, n.key, n.attributes].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const current = visible.find(n => n.key === focus) ?? visible[0];
  const writable = data?.writable;

  function navigate(key: string) {
    search('');
    filter(undefined);
    select(key);
  }
  async function load(key: string, version?: number) {
    wait(true);
    report('');
    try {
      const options = ((await client.ListModels({})).items ?? []).filter(m => m.published);
      const next = options.find(m => m.id === key) ?? options[0];
      const graph = next && await client.InstanceGraph({ id: next.id, version: version || next.published, focus: '' });
      list(options);
      show(graph);
      choose(next?.id ?? '');
      navigate('');
    } catch (e) {
      report(failure(e));
    } finally {
      wait(false);
    }
  }
  async function disconnect(edge: Connection) {
    wait(true);
    report('');
    try {
      show(await client.Disconnect({ id, version: model?.version, ref: edge.ref }));
      void toast.success('已解除关联');
    } catch (e) {
      report(failure(e));
    } finally {
      wait(false);
    }
  }
  return <Spin spinning={busy}>
    {messages}
    {error && <Alert showIcon title={error} type="error" action={<Button onClick={() => void load(id)}>重试</Button>} />}
    {!model && !busy && !error && <Card><Empty description="暂无已发布模型">
      <Typography.Paragraph type="secondary">在建模中心新建模型，可选择项目协作模板。保存草稿并发布后，即可录入实例。</Typography.Paragraph>
      <Button type="primary" onClick={studio}>前往建模中心</Button>
    </Empty></Card>}
    {model && <>
      <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 16 }}>
        <Space wrap>
          <Select aria-label="实例模型" value={id} style={{ width: 220 }} onChange={v => void load(v)}
            options={models.map(m => ({ value: m.id, label: m.title + ' · ' + m.id }))} />
          <Select aria-label="模型版本" value={model.version} style={{ width: 128 }} onChange={v => void load(id, v)}
            options={Array.from({ length: info?.published ?? 0 }, (_, i) => {
              const v = (info?.published ?? 0) - i;
              return { value: v, label: 'v' + v + (i ? ' · 历史' : ' · 当前') };
            })} />
          <Button icon={<ReloadOutlined />} onClick={() => void load(id)}>刷新</Button>
        </Space>
        <Space wrap>
          <Tag>{nodes.length} 个实例</Tag><Tag>{edges.length} 条关联</Tag>
          {writable && <Button type="primary" icon={<PlusOutlined />} onClick={() => edit({ mode: 'new' })}>新建实例</Button>}
        </Space>
      </Flex>
      {!writable && <Alert type="info" showIcon title="历史版本只读。切换到当前发布版本可录入新实例。" style={{ marginBottom: 16 }} />}
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <Card title="实例目录">
            <Space wrap style={{ marginBottom: 16 }}>
              <Select placeholder="全部类型" aria-label="筛选对象类型" allowClear value={kind} onChange={filter} style={{ width: 140 }}
                options={Object.entries(model.types).map(([value, t]) => ({ value, label: t.name }))} />
              <Input allowClear placeholder="搜索编号、名称或属性" prefix={<SearchOutlined />} value={query} onChange={e => search(e.target.value)} />
            </Space>
            <Table<Instance> size="small" rowKey="key" dataSource={visible} scroll={{ x: 410 }} pagination={{ pageSize: 10, hideOnSinglePage: true, showSizeChanger: false }}
              rowClassName={n => n === current ? 'selected-instance' : ''}
              locale={{ emptyText: nodes.length ? '没有匹配的实例' : '此版本还没有实例' }}
              columns={[
                { title: '实例名称', render: (_, n) => <Button type="link" onClick={() => select(n.key ?? '')} style={{ height: 'auto', whiteSpace: 'normal' }}>{n.title}</Button> },
                { title: '编号', dataIndex: 'key' },
                { title: '类型', render: (_, n) => <Tag>{model.types[n.kind ?? ''].name}</Tag> },
              ]} />
          </Card>
        </Col>
        <Col xs={24} xl={12}>
          <Card>
            {current ? <>
              <Flex gap={10} justify="space-between" align="start" wrap style={{ marginBottom: 12 }}>
                <Typography.Title level={4} style={{ margin: 0 }}>{current.title}</Typography.Title>
                {writable && <Space>
                  <Button icon={<EditOutlined />} onClick={() => edit({ mode: 'edit', node: current })}>编辑实例</Button>
                  <Button icon={<LinkOutlined />} disabled={!Object.values(model.links).some(l => l.from === current.kind)}
                    onClick={() => edit({ mode: 'connect', node: current })}>建立关联</Button>
                </Space>}
              </Flex>
              <Neighborhood key={current.key} current={current} nodes={nodes} edges={edges} model={model}
                navigate={navigate} remove={writable ? disconnect : undefined} />
            </> : <Empty description="选择一个实例查看属性和关联图谱" />}
          </Card>
        </Col>
      </Row>
      {editor && <InstanceForm client={client} model={model} id={id} nodes={nodes} editor={editor}
        close={() => edit(undefined)} saved={(next, key) => {
          edit(undefined);
          show(next);
          report('');
          navigate(key);
          void toast.success(editor.mode === 'connect' ? '已建立关联' : '实例已保存');
        }} />}
    </>}
  </Spin>;
}
