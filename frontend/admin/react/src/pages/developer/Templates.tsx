import { useState } from 'react';
import { Button, Card, Descriptions, Drawer, Flex, Table, Tag, Tabs, Typography } from 'antd';
import ListPanel from '@/components/ListPanel';

import SupplyList from './SupplyList';
import StepForm from './StepForm';

const templates = [
  { id: 'Directory', name: '列表与详情', layout: '查询工具栏、表格、详情抽屉', component: 'ListPanel · Table · Drawer',
    note: '筛选条件放左侧，主操作放右侧。名称可点击，详情在抽屉中展开，关闭后保留查询条件。' },
  { id: 'Modeling', name: '建模编辑', layout: '版本选择、操作栏、编辑区', component: 'Card · Form · Modal',
    note: '区分保存和发布。未保存时离开页面或刷新需确认，历史版本保持只读。' },
  { id: 'Instances', name: '主从工作区', layout: '左侧目录、右侧详情', component: 'Row · Col · Descriptions',
    note: '窄屏下目录和详情纵向排列，横向滚动限制在表格或画布内。' },
  { id: 'Dashboard', name: '首页看板', layout: '模型摘要、统计、关联明细', component: 'Statistic · Progress · List',
    note: '按当前权限读取数据，标明数据版本。未发布、加载失败和数量为零分别呈现。' },
];

function Guide() {
  const [query, search] = useState('');
  const [selected, choose] = useState<typeof templates[number]>();
  const rows = templates.filter(row => (row.name + row.id).toLowerCase().includes(query.trim().toLowerCase()));
  return <Flex vertical gap={12}>
    <Card size="small" title="工作区布局">
      <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }}>
        <Descriptions.Item label="桌面留白">12 px</Descriptions.Item>
        <Descriptions.Item label="移动留白">8 px</Descriptions.Item>
        <Descriptions.Item label="区块间距">12 px</Descriptions.Item>
        <Descriptions.Item label="控件间距">8 px</Descriptions.Item>
      </Descriptions>
      <Typography.Text type="secondary">面包屑和页签显示页面名称，正文直接从业务内容开始。卡片标题只描述区块内容。</Typography.Text>
    </Card>
    <ListPanel title="模板示例" query={query} onQuery={search} refresh={() => search('')}>
      <Table size="small" rowKey="id" dataSource={rows} pagination={false} scroll={{ x: 620 }} columns={[
        { title: '模板', dataIndex: 'name', render: (_, row) => <Button type="link" onClick={() => choose(row)}>{row.name}</Button> },
        { title: '标识', dataIndex: 'id', render: id => <Tag>{id}</Tag> },
        { title: '页面结构', dataIndex: 'layout' },
        { title: '推荐组件', dataIndex: 'component' },
      ]} />
    </ListPanel>
    <Drawer title={selected?.name} open={!!selected} onClose={() => choose(undefined)}>
      {selected && <Flex vertical gap={12}>
        <Typography.Text strong>{selected.layout}</Typography.Text>
        <Typography.Text>{selected.note}</Typography.Text>
        <Typography.Text type="secondary">{selected.component}</Typography.Text>
        <Typography.Text code copyable>{'src/pages/ontology/' + selected.id + '.tsx'}</Typography.Text>
      </Flex>}
    </Drawer>
  </Flex>;
}

export default function Templates() {
  return <Tabs destroyOnHidden tabBarExtraContent={<Typography.Text type="secondary">演示数据</Typography.Text>} items={[
    { key: 'list', label: '列表页', children: <SupplyList /> },
    { key: 'tree', label: '左树右表', children: <SupplyList layout="tree" /> },
    { key: 'split', label: '主从详情', children: <SupplyList layout="split" /> },
    { key: 'steps', label: '分步表单', children: <StepForm /> },
    { key: 'guide', label: '布局规范', children: <Guide /> },
  ]} />;
}
