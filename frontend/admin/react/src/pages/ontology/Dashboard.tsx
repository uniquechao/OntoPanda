import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@go-wind/admin-react';
import { Alert, Button, Card, Col, Empty, Flex, List, Progress, Row, Skeleton, Space, Statistic, Tag, Typography, theme } from 'antd';
import { ApartmentOutlined, ArrowRightOutlined, ClusterOutlined, DatabaseOutlined, FieldNumberOutlined, NodeIndexOutlined, PartitionOutlined } from '@ant-design/icons';
import KnowledgeNetwork from '@/components/KnowledgeNetwork';
import { modelingClient, type Model } from './api';

export default function Dashboard({ platform }: { platform: boolean }) {
  const token = useAuthStore(s => s.accessToken) ?? '';
  const navigate = useNavigate();
  const { token: palette } = theme.useToken();
  const [model, setModel] = useState<Model>();
  const [error, setError] = useState(false);
  const [instances, setInstances] = useState<number | string>('读取中');
  const [focus, select] = useState('');

  useEffect(() => {
    let active = true;
    const client = modelingClient(token);
    async function read() {
      const snapshot = await client.Current({});
      if (!active) return;
      const data = JSON.parse(snapshot.document ?? '') as Model;
      setModel(data);
      if (!platform || data.status !== 'published') return;
      try {
        const view = await client.InstanceGraph({ id: 'plm', version: data.version, focus: '' });
        if (active) setInstances(view.nodes?.length ?? 0);
      } catch {
        if (active) setInstances('读取失败');
      }
    }
    read().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [platform, token]);

  if (error) return <Alert type="error" showIcon title="无法加载模型，请刷新页面重试" />;
  if (!model) return <Card><Skeleton active /></Card>;
  const published = model.status === 'published';
  const links = Object.entries(model.links ?? {});
  const types = Object.entries(model.types).map(([id, item]) => ({
    id, name: item.name, fields: Object.keys(item.fields).length,
    related: links.filter(([, link]) => link.from === id || link.to === id),
  })).sort((a, b) => b.related.length - a.related.length);
  const current = types.find(t => t.id === focus) ?? types[0];
  const max = types[0]?.related.length || 1;
  const metrics = [
    { label: '对象类型', value: types.length, icon: <ClusterOutlined /> },
    { label: '对象属性', value: types.reduce((n, item) => n + item.fields, 0), icon: <FieldNumberOutlined /> },
    { label: '关系类型', value: links.length, icon: <PartitionOutlined /> },
    { label: '业务路径', value: Object.keys(model.paths ?? {}).length, icon: <NodeIndexOutlined /> },
  ];

  return <Flex vertical gap={12}>
    <Flex align="center" justify="space-between" className="model-banner" style={{ borderRadius: palette.borderRadiusLG }}>
      <Flex vertical align="start" gap={12}>
        <Space wrap><span>当前模型</span><Tag color="cyan">{published ? '已发布' : '内置示例'} · V{model.version}</Tag></Space>
        <h1>{model.title || 'PLM 工程变更'}</h1>
        <Space wrap>
          <Button onClick={() => navigate('/ontology/model')} icon={<ArrowRightOutlined />} iconPlacement="end">查看模型</Button>
          {platform && <Button ghost icon={<ApartmentOutlined />} onClick={() => navigate('/ontology/studio')}>进入建模中心</Button>}
        </Space>
      </Flex>
      <KnowledgeNetwork />
    </Flex>
    <Card size="small">
      <Row gutter={[12, 12]}>
        {metrics.map(m => <Col xs={12} md={6} key={m.label}>
          <Statistic title={<Space><span style={{ color: palette.colorPrimary }}>{m.icon}</span>{m.label}</Space>}
            value={m.value} style={{ paddingInline: 8 }} />
        </Col>)}
      </Row>
    </Card>
    <Row gutter={[12, 12]}>
      <Col xs={24} lg={13}>
        <Card size="small" title="对象关系分布" extra={<Typography.Text type="secondary">按关系数排序</Typography.Text>}>
          <Flex vertical gap={6} style={{ maxHeight: 400, overflowY: 'auto' }}>
            {!types.length && <Empty description="暂无对象类型" />}
            {types.map(t => <Flex key={t.id} align="center" gap={12}>
              <Button type={current.id === t.id ? 'primary' : 'text'} aria-pressed={current.id === t.id}
                style={{ width: 116, flexShrink: 0, justifyContent: 'start' }} onClick={() => select(t.id)}>
                <Typography.Text ellipsis={{ tooltip: t.name }} style={{ color: 'inherit' }}>{t.name}</Typography.Text>
              </Button>
              <Progress percent={100 * t.related.length / max} showInfo={false} size="small"
                strokeColor={current.id === t.id ? palette.colorPrimary : '#39b6a1'} />
              <Typography.Text style={{ minWidth: 24 }}>{t.related.length}</Typography.Text>
            </Flex>)}
          </Flex>
        </Card>
      </Col>
      <Col xs={24} lg={11}>
        <Flex vertical gap={12}>
          {platform && <Card size="small">
            <Flex align="center" justify="space-between" wrap gap={8}>
              <Space><DatabaseOutlined />当前版本实例
                <Tag color={published ? 'cyan' : 'default'}>{published ? instances : '模型尚未发布'}</Tag>
              </Space>
              <Button size="small" type="link" onClick={() => navigate('/ontology/instances')}>实例中心<ArrowRightOutlined /></Button>
            </Flex>
          </Card>}
          <Card size="small" title={current ? current.name + ' · 关联明细' : '关联明细'}>
            <List size="small" style={{ maxHeight: 294, overflowY: 'auto' }} dataSource={current?.related ?? []}
              locale={{ emptyText: '暂无关联关系' }} renderItem={([id, link]) =>
                <List.Item>
                  <Space wrap size={6}>
                    <Tag>{link.name || id}</Tag>
                    <Typography.Text>{model.types[link.from]?.name || link.from}</Typography.Text>
                    <ArrowRightOutlined style={{ color: palette.colorTextSecondary }} />
                    <Typography.Text>{model.types[link.to]?.name || link.to}</Typography.Text>
                  </Space>
                </List.Item>} />
          </Card>
        </Flex>
      </Col>
    </Row>
  </Flex>;
}
