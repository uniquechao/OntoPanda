import { useState } from 'react';
import { Card, Flex, Input, List, Segmented, Tabs, Typography } from 'antd';
import { DeleteOutlined, DownloadOutlined, EditOutlined, PlusOutlined, ReloadOutlined, SaveOutlined, SearchOutlined } from '@ant-design/icons';
import { lucideIconNames } from '@/components/common/iconifyOffline';
import { getIconFromName } from '@/layouts/MainLayout/utils/iconResolver';
import BrandKit from './BrandKit';

const actions = { SearchOutlined, ReloadOutlined, PlusOutlined, EditOutlined, SaveOutlined, DeleteOutlined, DownloadOutlined };
const menus = lucideIconNames.map(name => 'lucide:' + name);

export default function Icons() {
  const [query, search] = useState('');
  const [kind, choose] = useState('menu');
  const [page, turn] = useState(1);
  const names = (kind === 'menu' ? menus : Object.keys(actions)).filter(name => name.toLowerCase().includes(query.trim().toLowerCase()));
  return <Tabs items={[
    { key: 'brand', label: '品牌资源', children: <BrandKit /> },
    { key: 'icons', label: '图标库', children: (
        <Card size="small">
          <Flex vertical gap={12}>
            <Flex wrap align="center" justify="space-between" gap={8}>
              <Segmented value={kind} options={[{ label: '菜单图标', value: 'menu' }, { label: '操作图标', value: 'action' }]}
                onChange={value => {
                  choose(value);
                  search('');
                  turn(1);
                }} />
              <Input style={{ maxWidth: 280 }} prefix={<SearchOutlined />} allowClear value={query} placeholder="搜索图标名称"
                onChange={e => {
                  search(e.target.value);
                  turn(1);
                }} />
            </Flex>
            <Typography.Text type="secondary">{kind === 'menu' ? '侧栏和页签共用路由的 meta.icon，使用本地 Lucide 图标。' :
              '操作使用 @ant-design/icons 线性图标。纯图标按钮要提供可访问名称和悬停提示。'}可复制图标名称。</Typography.Text>
            <List grid={{ gutter: 12, xs: 1, sm: 2, lg: 3, xxl: 4 }} dataSource={names}
              pagination={{ current: page, pageSize: 16, hideOnSinglePage: true, showSizeChanger: false, onChange: turn }}
              renderItem={name => {
                const Icon = actions[name as keyof typeof actions];
                return <List.Item><Card size="small">
                  <Flex align="center" gap={12}>
                    <span style={{ display: 'flex', fontSize: 20 }}>{Icon ? <Icon /> : getIconFromName(name)}</span>
                    <Typography.Text copyable style={{ overflowWrap: 'anywhere' }}>{name}</Typography.Text>
                  </Flex>
                </Card></List.Item>;
              }} />
          </Flex>
        </Card>
    ) },
  ]} />;
}
