import { useState } from 'react';
import { ArrowLeftOutlined, ArrowRightOutlined, DisconnectOutlined } from '@ant-design/icons';
import { Button, Descriptions, Empty, Flex, Pagination, Popconfirm, Space, Tag, Tooltip, Typography } from 'antd';
import type { Connection, Instance } from '../../../generated/modeling/service/v1';
import type { Model } from './api';

function fields(data?: string) {
  return Object.entries(JSON.parse(data || '{}') as Record<string, string | number | boolean>).map(([key, v]) => ({
    key, label: key, children: <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>{typeof v === 'boolean' ? v ? '是' : '否' : String(v)}</Typography.Text>,
  }));
}

export default function Neighborhood({ model, current, nodes, edges, navigate, remove }: {
  model: Model; current: Instance; nodes: Instance[]; edges: Connection[]; navigate: (k: string) => void;
  remove?: (edge: Connection) => void;
}) {
  const [page, setPage] = useState(1);
  const adjacent = edges.filter(e => e.source === current.key || e.target === current.key);
  const attrs = fields(current.attributes);
  const start = (Math.min(page, Math.ceil(adjacent.length / 5)) - 1) * 5;
  const visible = adjacent.slice(start, start + 5);
  const height = visible.length * 90;
  return <>
    <Space wrap>
      <Tag color="cyan">{model.types[current.kind ?? ''].name}</Tag>
      <Typography.Text code copyable>{current.key}</Typography.Text>
      <Typography.Text type="secondary">修订 {current.revision}</Typography.Text>
    </Space>
    {!!attrs.length && <Descriptions size="small" column={1} items={attrs} style={{ marginTop: 16 }} />}
    <Typography.Title level={5}>关联图谱 · {adjacent.length}</Typography.Title>
    {adjacent.length ? <>
      <div style={{ overflowX: 'auto' }}>
        <div className="neighbors" style={{ height }}>
          <Tag className="focus-node" color="cyan">{current.title}</Tag>
          <svg width="100%" height={height} aria-hidden="true">
            {visible.map((edge, i) => <path key={edge.ref} d={`M 104 ${height / 2} C 150 ${height / 2} 123 ${i * 90 + 45} 166 ${i * 90 + 45}`}
              fill="none" stroke="#73afa7" strokeWidth="1.6" />)}
          </svg>
          {visible.map((edge, i) => {
            const out = edge.source === current.key;
            const other = nodes.find(n => n.key === (out ? edge.target : edge.source));
            const name = model.links[edge.kind ?? ''].name || edge.kind;
            const properties = fields(edge.attributes);
            return <Flex key={edge.ref} align="center" gap={8} className="neighbor" style={{ top: i * 90 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <Tooltip title={properties.length ? <Descriptions column={1} items={properties} /> : <Typography.Text>{edge.kind}</Typography.Text>} color="white">
                  <Tag color={out ? 'cyan' : 'blue'} icon={out ? <ArrowRightOutlined /> : <ArrowLeftOutlined />}>{name}{properties.length > 0 && ' · 属性'}</Tag>
                </Tooltip>
                <Button block onClick={() => navigate(other?.key ?? '')} title={other?.title}>
                  <Typography.Text ellipsis>{other?.title} · {other?.key}</Typography.Text>
                </Button>
              </div>
              {remove && <Popconfirm title={'解除与 ' + other?.title + ' 的关联？'} okText="确认解除" onConfirm={() => remove(edge)}>
                <Button icon={<DisconnectOutlined />} aria-label={'解除关联 ' + other?.key} type="text" danger />
              </Popconfirm>}
            </Flex>;
          })}
        </div>
      </div>
      <Pagination size="small" hideOnSinglePage pageSize={5} current={start / 5 + 1} total={adjacent.length} onChange={setPage} showSizeChanger={false} />
    </> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无关联" />}
  </>;
}
