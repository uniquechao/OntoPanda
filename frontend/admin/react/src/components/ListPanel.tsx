import type { PropsWithChildren, ReactNode } from 'react';
import { Button, Card, Flex, Input } from 'antd';
import { ReloadOutlined, SearchOutlined } from '@ant-design/icons';

type Props = PropsWithChildren<{
  title?: ReactNode;
  query: string;
  onQuery: (query: string) => void;
  refresh: () => void;
  actions?: ReactNode;
}>;

export default function ListPanel({ title, query, onQuery, refresh, actions, children }: Props) {
  return <Card size="small" title={title}>
    <Flex wrap align="center" justify="space-between" gap={8} style={{ marginBottom: 12 }}>
      <Flex wrap gap={8}>
        <Input style={{ width: 210, maxWidth: '100%' }} prefix={<SearchOutlined />} aria-label="搜索名称或标识"
          placeholder="搜索名称或标识" allowClear value={query} onChange={e => onQuery(e.target.value)} />
        <Button icon={<ReloadOutlined />} onClick={refresh}>刷新</Button>
      </Flex>
      {actions}
    </Flex>
    {children}
  </Card>;
}
