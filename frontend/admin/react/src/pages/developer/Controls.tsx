import { useState } from 'react';
import { Alert, App, Badge, Button, Card, Cascader, Checkbox, Col, DatePicker, Empty, Flex, Form, Input, InputNumber, Radio, Row, Select, Skeleton, Space, Switch, Tag, TimePicker, TreeSelect, Typography } from 'antd';
import { CheckCircleOutlined, CloseCircleOutlined, WarningOutlined } from '@ant-design/icons';

const materials = ['MTR-88 · 无刷电机', 'FAN-88 · 离心叶轮', 'HSG-88 · 风筒外壳', 'PCB-88 · 温控板'];
const teams = ['采购','工程','供应商质量','制造','仓储'];
const options = (items: string[]) => items.map(value => ({ value, label: value }));
const groups = [
  { value: '动力系统', label: '动力系统', children: options(materials.slice(0,2)) },
  { value: '机身总成', label: '机身总成', children: options(materials.slice(2)) },
];

export function Controls() {
  const [enabled, enable] = useState(true);
  const [choices, choose] = useState(['采购','工程']);
  const [material, select] = useState<string>(materials[0]);
  const [vendor, setVendor] = useState('供应商 A');
  const [labels, setLabels] = useState(['试制','重点跟踪']);
  return <Row gutter={[12,12]}>
    <Col xs={24} lg={12}>
      <Card size="small" title="下拉选择">
        <Form layout="vertical">
          <Form.Item label="普通下拉 · 供应商" htmlFor="example-vendor">
            <Select id="example-vendor" value={vendor} onChange={setVendor} options={options(['供应商 A','供应商 B','供应商 C'])} />
          </Form.Item>
          <Form.Item label="搜索下拉 · 物料" htmlFor="example-part" extra="可输入名称或编码，如电机、MTR。">
            <Select id="example-part" showSearch={{ optionFilterProp: 'label' }} value={material} onChange={select} options={options(materials)}
              notFoundContent="没有匹配的物料" />
          </Form.Item>
          <Form.Item label="下拉多选 · 复核部门" htmlFor="example-teams">
            <Select id="example-teams" mode="multiple" allowClear placeholder="选择部门" value={choices} onChange={choose} options={options(teams)} />
          </Form.Item>
          <Form.Item label="标签输入 · 回车添加" htmlFor="example-tags">
            <Select id="example-tags" mode="tags" allowClear value={labels} onChange={setLabels} tokenSeparators={['，',',']} options={options(['试制','重点跟踪','首批'])} />
          </Form.Item>
        </Form>
      </Card>
    </Col>
    <Col xs={24} lg={12}>
      <Flex vertical gap={12}>
        <Card size="small" title="状态与标签" extra={<Switch aria-label="启用跟踪" checked={enabled} onChange={enable} />}>
          <Flex vertical gap={12}>
            <Space wrap><Badge status={enabled ? 'success' : 'default'} text={enabled ? '跟踪中' : '跟踪暂停'} />
              <Typography.Text strong>{material}</Typography.Text><Tag>{vendor}</Tag></Space>
            <Flex wrap gap={8}>复核部门
              {choices.length ? choices.map(team => <Tag color="blue" key={team}>{team}</Tag>) : '未选择'}
            </Flex>
            <Flex wrap gap={8}>物料标签
              {labels.length ? labels.map(label => <Tag key={label} color="cyan" closable
                onClose={event => {
                  event.preventDefault();
                  setLabels(labels.filter(item => item !== label));
                }}>{label}</Tag>) : '无'}
            </Flex>
          </Flex>
        </Card>
        <Card size="small" title="层级与选项">
          <Form layout="vertical">
            <Form.Item label="树选择">
              <TreeSelect allowClear treeDefaultExpandAll placeholder="按总成选择物料" treeData={groups}
                fieldNames={{ label: 'label', value: 'value', children: 'children' }} />
            </Form.Item>
            <Form.Item label="级联选择"><Cascader options={groups} placeholder="总成 / 物料" /></Form.Item>
            <Form.Item label="优先级"><Radio.Group options={['普通','紧急']} defaultValue="普通" /></Form.Item>
            <Checkbox.Group options={['到货提醒','复核提醒']} defaultValue={['到货提醒']} />
          </Form>
        </Card>
      </Flex>
    </Col>
  </Row>;
}

export function DateControls() {
  return <Card size="small" title="日期、时间与数量">
    <Form layout="vertical">
      <Row gutter={16}>
        <Col xs={24} md={12}><Form.Item label="计划到货日" name="date"><DatePicker placeholder="选择日期" /></Form.Item></Col>
        <Col xs={24} md={12}><Form.Item label="收货时段" name="time"><TimePicker.RangePicker format="HH:mm" /></Form.Item></Col>
        <Col xs={24} md={12}><Form.Item label="交货周期" name="period"><DatePicker.RangePicker /></Form.Item></Col>
        <Col xs={24} md={12}><Form.Item label="样品数量" name="count"><InputNumber min={1} max={1000} precision={0} /></Form.Item></Col>
      </Row>
      <Form.Item label="备注" name="note"><Input.TextArea maxLength={120} showCount autoSize={{ minRows: 2 }} /></Form.Item>
      <Button htmlType="reset">重置全部</Button>
    </Form>
  </Card>;
}

const feedback = { success: '供货记录已保存', warning: '供货资质待复核，请先补齐资料', error: '保存失败，物料编码已存在' };
export function Feedback() {
  const { message, notification } = App.useApp();
  const [type, change] = useState<keyof typeof feedback>('success');
  const [state, show] = useState('加载中');
  function trigger(next: keyof typeof feedback) {
    change(next);
    void message[next](feedback[next]);
  }
  return <Flex vertical gap={12}>
    <Card size="small" title="操作反馈">
      <Flex vertical gap={12}>
        <Space wrap>
          <Button icon={<CheckCircleOutlined />} onClick={() => trigger('success')}>成功提示</Button>
          <Button icon={<WarningOutlined />} onClick={() => trigger('warning')}>警告提示</Button>
          <Button danger icon={<CloseCircleOutlined />} onClick={() => trigger('error')}>错误提示</Button>
          <Button onClick={() => notification.open({ title: '复核提醒', description: '请核对 MTR-88 的供货版本。' })}>通知提醒</Button>
        </Space>
        <Alert type={type} showIcon title={feedback[type]} />
        <Typography.Text type="secondary">轻提示用于即时结果，需要持续处理的信息留在页面内。</Typography.Text>
      </Flex>
    </Card>
    <Card size="small" title="列表状态">
      <Flex vertical gap={12}>
        <Radio.Group value={state} onChange={e => show(e.target.value)} options={['加载中','暂无数据','加载失败','已加载']} />
        {state === '加载中' && <Skeleton active />}
        {state === '暂无数据' && <Empty description="暂无供货记录" />}
        {state === '加载失败' && <Alert type="error" showIcon title="无法读取供货记录" action={<Button onClick={() => show('已加载')}>重新加载</Button>} />}
        {state === '已加载' && <Alert type="success" showIcon title="示例记录已加载" />}
      </Flex>
    </Card>
  </Flex>;
}
