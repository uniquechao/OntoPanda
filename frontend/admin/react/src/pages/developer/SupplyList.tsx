import { useState, type Key } from 'react';
import { App, Button, Card, Col, DatePicker, Descriptions, Drawer, Empty, Flex, Form, Input, Row, Select, Space, Table, Tag, Tree, Typography } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import ListPanel from '@/components/ListPanel';

const categories = ['电机', '叶轮', '外壳', '控制板'];
const statuses = ['待复核', '已确认', '已退回'];
const options = (values: string[]) => values.map(value => ({ value, label: value }));
type Part = { code: string; name: string; category: string; supplier: string; date: string; status: string };
type Draft = Omit<Part, 'date'> & { date: Dayjs };
const samples: Part[] = Array.from({ length: 32 }, (_, i) => ({
  code: ['MTR','FAN','HSG','PCB'][i % 4] + '-' + (88 + Math.floor(i / 4)),
  name: ['无刷电机', '离心叶轮', '风筒外壳', '温控板'][i % 4] + (i < 16 ? ' B 版' : ' A 版'),
  category: categories[i % 4], supplier: '供应商 ' + 'ABC'[i % 3],
  date: dayjs('2026-05-11').add(i,'day').format('YYYY-MM-DD'), status: statuses[(i + Math.floor(i / 4)) % 3],
}));
const root = '全部物料';
const treeData = [{ title: root, key: root, children: categories.map(key => ({ title: key, key })) }];

export function PartDetails({ row }: { row: Part }) {
  return <Descriptions column={1} size="small" bordered items={[
    { label: '物料编码', children: row.code }, { label: '名称', children: row.name },
    { label: '分类', children: row.category }, { label: '供应商', children: row.supplier },
    { label: '计划到货', children: row.date }, { label: '状态', children: row.status },
  ]} />;
}

export default function SupplyList({ layout = 'list' }: { layout?: 'list' | 'tree' | 'split' }) {
  const [rows, setRows] = useState(samples);
  const [category, choose] = useState(root);
  const [query, search] = useState('');
  const [status, filter] = useState<string>();
  const [range, period] = useState<[Dayjs, Dayjs] | null>(null);
  const [page, turn] = useState(1);
  const [limit, resize] = useState(5);
  const [keys, select] = useState<Key[]>([]);
  const [detail, inspect] = useState<Part>();
  const [editor, edit] = useState<Part | 'new'>();
  const [form] = Form.useForm<Draft>();
  const { message, modal } = App.useApp();
  const split = layout === 'split';
  const visible = rows.filter(r => (category === root || r.category === category) &&
    (!status || r.status === status) && (!range || (r.date >= range[0].format('YYYY-MM-DD') && r.date <= range[1].format('YYYY-MM-DD'))) &&
    [r.code, r.name, r.supplier].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const current = Math.min(page, Math.max(1, Math.ceil(visible.length / limit)));
  const focus = visible.find(r => r.code === detail?.code) ?? visible[(current - 1) * limit];

  function resetPage() {
    turn(1);
    select([]);
    inspect(undefined);
  }
  function clear() {
    search('');
    filter(undefined);
    period(null);
    resetPage();
  }
  function remove(codes: Key[]) {
    if (!codes.length) return void message.warning('请先选择物料');
    modal.confirm({ title: '删除选中的 ' + codes.length + ' 条演示物料？', content: '只影响本页示例，切换模板后恢复。',
      okText: '确认删除', okButtonProps: { danger: true }, cancelText: '取消', onOk: () => {
        setRows(rows.filter(r => !codes.includes(r.code)));
        select([]);
        inspect(undefined);
        void message.success('已删除 ' + codes.length + ' 条演示物料');
      } });
  }
  function start(row: Part | 'new') {
    edit(row);
  }
  function save(values: Draft) {
    const code = values.code.trim().toUpperCase();
    if (editor === 'new' && rows.some(r => r.code === code)) {
      form.setFields([{ name: 'code', errors: ['物料编码已存在'] }]);
      return void message.error('保存失败，请更换物料编码');
    }
    const next = { ...values, code, name: values.name.trim(), supplier: values.supplier.trim(), date: values.date.format('YYYY-MM-DD') };
    setRows(editor === 'new' ? [next, ...rows] : rows.map(r => r.code === code ? next : r));
    if (category !== root) choose(next.category);
    clear();
    edit(undefined);
    void message.success('演示物料已保存');
  }
  const initial = !editor || editor === 'new'
    ? { category: category === root ? categories[0] : category, status: statuses[0] }
    : { ...editor, date: dayjs(editor.date) };
  const list = <ListPanel title={'供货清单 · ' + visible.length + ' 条'} query={query}
    onQuery={value => {
      search(value);
      resetPage();
    }} refresh={() => {
      clear();
      void message.success('已刷新当前示例列表');
    }} actions={<Space wrap>
      <Button danger icon={<DeleteOutlined />} onClick={() => remove(keys)}>批量删除{keys.length ? ' (' + keys.length + ')' : ''}</Button>
      <Button type="primary" icon={<PlusOutlined />} onClick={() => start('new')}>新增物料</Button>
    </Space>}>
    <Flex wrap gap={8} style={{ marginBottom: 12 }}>
      <Select style={{ width: 132 }} aria-label="供货状态" placeholder="全部状态" allowClear value={status}
        options={options(statuses)} onChange={value => {
          filter(value);
          resetPage();
        }} />
      <DatePicker.RangePicker allowClear value={range} placeholder={['到货起日','到货止日']}
        onChange={values => {
          period(values?.[0] && values[1] ? [values[0],values[1]] : null);
          resetPage();
        }} />
      <Button onClick={clear}>重置筛选</Button>
    </Flex>
    <Table<Part> size="small" rowKey="code" scroll={{ x: 720 }} dataSource={visible}
      locale={{ emptyText: <Empty description="没有匹配的物料"><Button onClick={clear}>清除筛选</Button></Empty> }}
      rowSelection={{ selectedRowKeys: keys, onChange: select }}
      pagination={{ current, pageSize: limit, pageSizeOptions: [5,10,20], showSizeChanger: true,
        showTotal: total => '共 ' + total + ' 条', onChange: (next,size) => {
          turn(size === limit ? next : 1);
          resize(size);
          inspect(undefined);
        } }}
      columns={[
        { title: '物料编码', dataIndex: 'code', render: (value, row) =>
          <Button type="link" onClick={() => inspect(row)}>{value}</Button> },
        { title: '名称', dataIndex: 'name' }, { title: '供应商', dataIndex: 'supplier' },
        { title: '计划到货', dataIndex: 'date', sorter: (a,b) => a.date.localeCompare(b.date) },
        { title: '状态', dataIndex: 'status', render: value =>
          <Tag color={['gold','green','red'][statuses.indexOf(value)]}>{value}</Tag> },
        { title: '操作', width: 146, render: (_,row) => <Space size={0}>
          <Button size="small" type="link" icon={<EditOutlined />} onClick={() => start(row)}>编辑</Button>
          <Button size="small" type="link" danger onClick={() => remove([row.code])}>删除</Button>
        </Space> },
      ]} />
  </ListPanel>;
  return <>
    <Row gutter={[12,12]}>
      {layout === 'tree' && <Col xs={24} lg={5}>
        <Card size="small" title="物料分类">
          <Tree blockNode defaultExpandAll treeData={treeData} selectedKeys={[category]} onSelect={selected => {
            choose(String(selected[0] || root));
            clear();
          }} />
        </Card>
      </Col>}
      <Col xs={24} lg={layout === 'tree' ? 19 : split ? 16 : 24}>{list}</Col>
      {split && <Col xs={24} lg={8}><Card size="small" title="当前物料">
        {focus ? <PartDetails row={focus} /> : <Empty description="未选中物料" />}
      </Card></Col>}
    </Row>
    <Drawer placement="right" title="物料详情" open={!split && !!detail} onClose={() => inspect(undefined)}>
      {detail && <PartDetails row={detail} />}
    </Drawer>
    <Drawer title={editor === 'new' ? '新增物料' : '编辑物料'} placement="right" open={!!editor} destroyOnHidden
      onClose={() => edit(undefined)} extra={<Button type="primary" onClick={() => form.submit()}>保存物料</Button>}>
      {editor && <Form form={form} layout="vertical" initialValues={initial} onFinish={save} preserve={false}
        onFinishFailed={() => void message.error('请检查必填项')}>
        <Form.Item label="物料编码" name="code" rules={[{ required: true, whitespace: true, message: '请输入物料编码' }]}>
          <Input disabled={editor !== 'new'} maxLength={24} /></Form.Item>
        <Form.Item label="名称" name="name" rules={[{ required: true, whitespace: true }]}><Input maxLength={48} /></Form.Item>
        <Form.Item label="分类" name="category" rules={[{ required: true }]}><Select options={options(categories)} /></Form.Item>
        <Form.Item label="供应商" name="supplier" rules={[{ required: true, whitespace: true }]}><Input maxLength={48} /></Form.Item>
        <Form.Item label="计划到货" name="date" rules={[{ required: true, message: '请选择日期' }]}><DatePicker /></Form.Item>
        <Form.Item label="状态" name="status"><Select options={options(statuses)} /></Form.Item>
        <Typography.Text type="secondary">仅更新演示数据，离开示例后恢复。</Typography.Text>
      </Form>}
    </Drawer>
  </>;
}
