import { useEffect, useState } from 'react';
import { Alert, Button, Card, Drawer, Input, List, Space, Table, Tag, Typography } from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { ApiError, modelingClient, request } from './api';
import type { Model, RecordData } from './api';

export default function Directory({ page, title, token }: { page: string; title: string; token: string }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [version, reload] = useState(0);
  const [result, setResult] = useState<{ rows?: RecordData[]; model?: Model; message?: string }>({});
  useEffect(() => {
    let active = true;
    async function load() {
      if (page === 'model') {
        const snapshot = await modelingClient(token).Current({});
        const model = JSON.parse(snapshot.document ?? '') as Model;
        const rows = Object.entries(model.types).map(([id, data]) => ({ id, name: data.name }));
        if (active) setResult({ model, rows });
      } else {
        const data = await request<{ items?: RecordData[] }>(page + '?page=1&pageSize=100', token);
        if (active) setResult({ rows: data.items ?? [] });
      }
    }
    load().catch((cause) => {
      if (!active) return;
      setResult({ message: cause instanceof ApiError ? cause.message : '数据加载失败' });
    });
    return () => {
      active = false;
    };
  }, [page, token, version]);
  function refresh() {
    setSelected('');
    setQuery('');
    setResult({});
    reload(v => v + 1);
  }
  const model = result.model;
  const rows = result.rows?.filter(r => [r.name, r.username, r.realname, r.id, r.code, r.path, r.meta?.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const links = Object.entries(model?.links ?? {}).filter(([, l]) => l.from === selected || l.to === selected);
  return <>
      <Card title={model ? <Space wrap>{model.title ?? 'PLM 工程变更'}<Tag color="cyan">版本 {model.version}</Tag><Tag>{model.status === 'published' ? '已发布' : '内置示例'}</Tag></Space> : title}>
        <Space wrap style={{ marginBottom: 20 }}>
          <Input prefix={<SearchOutlined />} placeholder="搜索名称或标识" allowClear value={query} onChange={e => setQuery(e.target.value)} />
          <Button icon={<ReloadOutlined />} onClick={refresh}>刷新</Button>
        </Space>
        {result.message ? <Alert type="error" title={result.message} /> :
          <Table<RecordData> rowKey="id" loading={!result.rows} dataSource={rows} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 540 }}
            columns={model ? [
              { title: '对象类型', dataIndex: 'name', render: (name, row) => <Button type="link" onClick={() => setSelected(row.id)}>{name}</Button> },
              { title: '标识', dataIndex: 'id' },
              { title: '属性数', render: (_, row) => Object.keys(model.types[row.id].fields).length },
              { title: '关联关系', render: (_, row) => Object.values(model.links).filter(l => l.from === row.id || l.to === row.id).length },
            ] : [
              { title: '名称', render: (_, row) => row.realname ?? row.name ?? row.meta?.title ?? row.username },
              { title: '账号或编码', render: (_, row) => row.username ?? row.code ?? row.path ?? '—' },
              { title: '状态', dataIndex: 'status', render: status => <Tag>{status ?? '—'}</Tag> },
            ]} />}
      </Card>
      <Drawer title={model?.types[selected]?.name} open={Boolean(selected)} onClose={() => setSelected('')}>
        <Typography.Title level={5}>属性</Typography.Title>
        <List dataSource={Object.entries(model?.types[selected]?.fields ?? {})} renderItem={([k,v]) =>
          <List.Item extra={<Tag>{v}</Tag>}><Typography.Text code>{k}</Typography.Text></List.Item>} />
        <Typography.Title level={5}>关联关系</Typography.Title>
        <List dataSource={links} renderItem={([k,v]) => <List.Item>
          <List.Item.Meta title={k} description={model?.types[v.from].name + ' → ' + model?.types[v.to].name} />
        </List.Item>} />
      </Drawer>
  </>;
}
