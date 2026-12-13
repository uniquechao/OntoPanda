import { useState } from 'react';
import { Alert, App, Button, Card, Col, Flex, Form, Input, Row, Select, Space, Tag, Tabs, Typography } from 'antd';
import { PlusOutlined, SaveOutlined } from '@ant-design/icons';

import { Controls, DateControls, Feedback } from './Controls';
import SupplyList from './SupplyList';

function Basics() {
  const [form] = Form.useForm();
  const [state, change] = useState('draft');
  const { message, modal } = App.useApp();
  return <Row gutter={[12, 12]}>
    <Col xs={24} lg={12}>
      <Card size="small" title="表单与校验" extra={<Tag>Ant Design 6</Tag>}>
        <Form form={form} layout="vertical" initialValues={{ scope: 'model' }} onFinish={() => {
          change('done');
          void message.success('示例校验通过，未写入业务数据');
        }}>
          <Form.Item name="name" label="名称" rules={[{ required: true, whitespace: true, message: '请输入名称' }]}>
            <Input allowClear maxLength={40} placeholder="例如，物料清单" />
          </Form.Item>
          <Form.Item name="scope" label="类型">
            <Select options={[{ label: '模型', value: 'model' }, { label: '实例', value: 'instance' }]} />
          </Form.Item>
          <Space wrap>
            <Button type="primary" icon={<SaveOutlined />} htmlType="submit">校验示例</Button>
            <Button onClick={() => {
              form.resetFields();
              change('draft');
            }}>重置表单</Button>
          </Space>
        </Form>
      </Card>
    </Col>
    <Col xs={24} lg={12}>
      <Flex vertical gap={12}>
        <Card size="small" title="操作层级">
          <Flex vertical gap={12}>
            <Typography.Text>每组只保留一个主操作。危险操作配合明确的二次确认。</Typography.Text>
            <Space wrap>
              <Button type="primary" icon={<PlusOutlined />} onClick={() => form.focusField('name')}>填写示例</Button>
              <Button danger onClick={() => modal.confirm({ title: '清空示例表单？', okText: '清空表单',
                cancelText: '取消', okButtonProps: { danger: true }, onOk: () => {
                  form.resetFields();
                  change('draft');
                } })}>清空示例</Button>
            </Space>
          </Flex>
        </Card>
        <Card size="small" title="状态与反馈">
          <Flex vertical gap={12}>
            <Space wrap><Tag>草稿</Tag><Tag color="processing">处理中</Tag><Tag color="success">已发布</Tag><Tag color="error">失败</Tag></Space>
            <Alert showIcon type={state === 'done' ? 'success' : 'info'}
              title={state === 'done' ? '示例校验通过' : '示例仅在当前页面生效'} />
            <Typography.Text type="secondary">标签同时使用文字和颜色。字段错误在对应控件下方说明，整页错误使用 Alert。</Typography.Text>
          </Flex>
        </Card>
      </Flex>
    </Col>
  </Row>;
}

export default function Components() {
  return <Tabs items={[
    { key: 'basic', label: '表单与按钮', children: <Basics /> },
    { key: 'selection', label: '选择与标签', children: <Controls /> },
    { key: 'time', label: '日期与输入', children: <DateControls /> },
    { key: 'table', label: '工具栏、分页与抽屉', children: <SupplyList /> },
    { key: 'feedback', label: '反馈与状态', children: <Feedback /> },
  ]} />;
}
