import { useState } from 'react';
import { Button, Card, DatePicker, Descriptions, Form, Input, Result, Select, Space, Steps } from 'antd';
import type { Dayjs } from 'dayjs';

type Delivery = { code: string; supplier: string; date: Dayjs };

export default function StepForm() {
  const [draft, setDraft] = useState<Delivery>();
  const [step, go] = useState(0);
  return <Card size="small" title="到货登记">
    <Steps size="small" current={step} items={['填写信息','核对内容','完成登记'].map(title => ({ title }))} />
    <div style={{ maxWidth: 520, margin: '24px auto' }}>
      {step === 0 && <Form<Delivery> layout="vertical" initialValues={draft} onFinish={values => {
        setDraft(values);
        go(1);
      }}>
        <Form.Item name="code" label="物料编码" rules={[{ required: true, whitespace: true, message: '请输入物料编码' }]}>
          <Input placeholder="例如 MTR-88" maxLength={24} />
        </Form.Item>
        <Form.Item name="supplier" label="供应商" rules={[{ required: true, message: '请选择供应商' }]}>
          <Select options={['供应商 A','供应商 B'].map(value => ({ value }))} /></Form.Item>
        <Form.Item name="date" label="到货日期" rules={[{ required: true, message: '请选择到货日期' }]}><DatePicker /></Form.Item>
        <Button htmlType="submit" type="primary">下一步</Button>
      </Form>}
      {step === 1 && draft && <>
        <Descriptions column={1} bordered size="small" items={[
          { label: '物料编码', children: draft.code }, { label: '供应商', children: draft.supplier },
          { label: '到货日期', children: draft.date.format('YYYY-MM-DD') },
        ]} />
        <Space style={{ marginTop: 12 }}><Button onClick={() => go(0)}>上一步</Button>
          <Button type="primary" onClick={() => go(2)}>确认登记</Button></Space>
      </>}
      {step === 2 && <Result status="success" title="演示登记完成" subTitle="未写入业务数据"
        extra={<Button onClick={() => {
          setDraft(undefined);
          go(0);
        }}>再登记一条</Button>} />}
    </div>
  </Card>;
}
