import { useState } from 'react';
import { ApiOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Descriptions, Drawer, Flex, Input, Popconfirm, Space, Table, Tag, Tooltip, Typography } from 'antd';
import { useAuthStore } from '@go-wind/admin-react';
import { consentClient } from '@/pages/ontology/api';
import type { Grant } from '../../../../generated/agent/service/v1';

export default function AgentGrants() {
  const { message } = App.useApp();
  const token = useAuthStore(s => s.accessToken) ?? '';
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Grant>();
  const [grants, setGrants] = useState<Grant[]>([]);

  async function manage(action: string, grantId?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const api = consentClient(token);
      const result = await api.Manage({ action, grantId, code: ['inspect', 'approve', 'reject'].includes(action) ? code : undefined });
      if (action === 'inspect') setPending(result.grants?.[0]);
      else if (action === 'list') setGrants(result.grants ?? []);
      else {
        setPending(undefined);
        setCode('');
        message.success(action === 'approve' ? '已授权，请返回命令行' : action === 'reject' ? '已拒绝' : '已撤销授权');
        const list = await api.Manage({ action: 'list', grantId: undefined, code: undefined });
        setGrants(list.grants ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '请求失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Tooltip title="Agent 授权">
      <Button type="text" aria-label="Agent 授权" icon={<ApiOutlined />} onClick={() => {
        setOpen(true);
        setGrants([]);
        void manage('list');
      }} />
    </Tooltip>
    <Drawer title="Agent 授权" destroyOnHidden open={open} size={560} onClose={() => {
      if (busy) return;
      setOpen(false);
      setPending(undefined);
      setCode('');
      setError('');
    }}>
      <Flex vertical gap={16}>
        <Typography.Text>在可信设备上运行 <Typography.Text code>ontocli auth login --device</Typography.Text>，然后输入显示的设备码。</Typography.Text>
        <Space.Compact block>
          <Input placeholder="输入设备码" aria-label="设备码" maxLength={11} disabled={busy}
            value={code} onChange={e => {
              setPending(undefined);
              setCode(e.target.value.toUpperCase());
            }} />
          <Button type="primary" loading={busy} disabled={code.replace('-', '').length !== 10}
            onClick={() => void manage('inspect')}>核对设备</Button>
        </Space.Compact>
        {error && <Alert type="error" showIcon title={error} />}
        {pending && <Card size="small" title="确认只读授权">
          <Flex vertical gap={12}>
            <Alert type="warning" showIcon title="客户端名称由对方填写。仅批准本人刚发起的请求，切勿替他人输入设备码。" />
            <Descriptions column={1} size="small" items={[
              { key: 'client', label: '客户端', children: pending.client },
              { key: 'account', label: '授权身份', children: '租户 ' + pending.tenantId + ' · 用户 ' + pending.userId },
              { key: 'scope', label: '数据范围', children: '本人可查员工的编号和姓名，可签发同范围短期令牌' },
              { key: 'ttl', label: '有效期', children: (pending.ttl ?? 0) + ' 秒，退出工作台后仍有效' },
            ]} />
            <Space>
              <Button type="primary" loading={busy} onClick={() => void manage('approve', pending.id)}>确认授权</Button>
              <Button disabled={busy} onClick={() => void manage('reject', pending.id)}>拒绝</Button>
            </Space>
          </Flex>
        </Card>}
        <Flex justify="space-between" align="center">
          <Typography.Text strong>有效授权</Typography.Text>
          <Button size="small" icon={<ReloadOutlined />} disabled={busy} onClick={() => void manage('list')}>刷新</Button>
        </Flex>
        <Table<Grant> dataSource={grants} rowKey="id" size="small" loading={busy} scroll={{ x: 430 }}
          locale={{ emptyText: '暂无有效授权' }} pagination={{ pageSize: 6, hideOnSinglePage: true }} columns={[
            { title: '客户端', dataIndex: 'client', render: (client: string, row) => <Flex vertical align="start">
              <Typography.Text>{client}</Typography.Text><Tag color="blue">通讯录只读</Tag>
              <Typography.Text type="secondary">{row.id?.slice(0, 8)}</Typography.Text></Flex> },
            { title: '到期与使用记录', render: (_, row) => <Flex vertical>
              <Typography.Text>{row.status === 'approved' ? '等待设备领取' : '生效中'} · {new Date(row.expiresAt ?? '').toLocaleString()}</Typography.Text>
              <Typography.Text type="secondary">{row.lastUsed ? '最近使用 ' + new Date(row.lastUsed).toLocaleString() : '尚未使用'}</Typography.Text></Flex> },
            { title: '操作', width: 76, render: (_, row) => <Popconfirm title="撤销该授权及全部派生令牌？"
              onConfirm={() => manage('revoke', row.id)}><Button type="link" danger size="small">撤销</Button></Popconfirm> },
          ]} />
      </Flex>
    </Drawer>
  </>;
}
