import { useState } from 'react';
import { Alert, DatePicker, Form, Input, InputNumber, Modal, Select, Typography } from 'antd';
import dayjs from 'dayjs';
import type { Instance, InstanceView, ModelingService } from '../../../generated/modeling/service/v1';
import type { Model } from './api';
import { ApiError } from './api';

type Values = Record<string, string | number | boolean | dayjs.Dayjs | null>;
type Data = { key: string; title: string; target: string; values?: Values };
export type Editor = { mode: 'new' | 'edit' | 'connect'; node?: Instance };

function parse(node: Instance | undefined, fields: Record<string, string>) {
  const result: Values = JSON.parse(node?.attributes ?? '{}');
  for (const [key, type] of Object.entries(fields)) {
    const v = result[key];
    if (typeof v === 'string' && /^(date|instant)/.test(type)) result[key] = dayjs(v);
  }
  return result;
}

function control(type: string, roles?: string[]) {
  if (roles?.length) return <Select options={roles.map(value => ({ value, label: value }))} />;
  switch (type) {
  case 'boolean':
    return <Select allowClear options={[{ value: 'yes', label: '是' }, { value: 'no', label: '否' }]} />;
  case 'integer':
    return <InputNumber style={{ width: '100%' }} min={Number.MIN_SAFE_INTEGER} max={Number.MAX_SAFE_INTEGER} />;
  case 'date':
  case 'instant':
    return <DatePicker style={{ width: '100%' }} showTime={type === 'instant'} />;
  default:
    return <Input.TextArea autoSize={{ minRows: 1, maxRows: 6 }} maxLength={2000} />;
  }
}

export default function InstanceForm({ editor, client, model, id, nodes, close, saved }: {
  editor: Editor; client: ModelingService; model: Model; id: string; nodes: Instance[];
  close: () => void; saved: (next: InstanceView, selected: string) => void;
}) {
  const { mode, node } = editor;
  const connect = mode === 'connect';
  const options = connect ? Object.entries(model.links).filter(([, l]) => l.from === node?.kind) : Object.entries(model.types);
  const [kind, select] = useState((!connect && node?.kind) || options[0][0]);
  const [error, report] = useState('');
  const [saving, setSaving] = useState(false);
  const link = connect ? model.links[kind] : undefined;
  const fields = connect ? link?.fields ?? {} : model.types[kind].fields;
  const initial = parse(connect ? undefined : node, fields);
  const [modal, context] = Modal.useModal();
  const [dirty, mark] = useState(false);
  const targets = nodes.filter(n => n.kind === link?.to);
  function cancel() {
    if (!dirty) return close();
    modal.confirm({ title: '放弃本次录入？', okText: '放弃录入', cancelText: '继续编辑', onOk: close });
  }
  async function submit(data: Data) {
    const values: Values = {};
    for (const [key, type] of Object.entries(fields)) {
      const v = data.values?.[key];
      if (v === undefined || v === null || v === '') continue;
      values[key] = dayjs.isDayjs(v) ? (type.startsWith('date') ? v.format('YYYY-MM-DD') : v.toISOString()) : v;
    }
    setSaving(true);
    report('');
    const attributes = JSON.stringify(values);
    try {
      const next = connect
        ? await client.Connect({ id, version: model.version, kind, source: node?.key, target: data.target, attributes })
        : await client.SaveInstance({ id, version: model.version, node: {
          kind, key: data.key, title: data.title, attributes, revision: node?.revision ?? 0,
        } });
      saved(next, connect ? node?.key ?? '' : data.key);
    } catch (err) {
      report(err instanceof ApiError ? err.message : '保存失败，请检查网络后重试');
    } finally {
      setSaving(false);
    }
  }
  return <Modal open mask={{ closable: false }} keyboard={!saving} closable={!saving} title={connect ? '建立关联' : mode === 'edit' ? '编辑实例' : '新建实例'}
    confirmLoading={saving} onCancel={cancel} cancelButtonProps={{ disabled: saving }}
    okButtonProps={{ htmlType: 'submit', form: 'instance-form', disabled: connect && !targets.length }}
    okText={connect ? '确认关联' : '保存实例'}>
    {context}
    <Form<Data> layout="vertical" id="instance-form" disabled={saving} onFinish={submit}
      initialValues={{ key: node?.key, title: node?.title, values: initial }} onValuesChange={() => mark(true)}>
      {connect && <Typography.Paragraph>起点 · {node?.title} ({node?.key})</Typography.Paragraph>}
      <Form.Item label={connect ? '关系类型' : '对象类型'}>
        <Select aria-label={connect ? '关系类型' : '对象类型'} disabled={saving || mode === 'edit'} value={kind}
          options={options.map(([value, t]) => ({ value, label: (t.name || value) + ' · ' + value }))}
          onChange={value => {
            select(value);
            mark(true);
          }} />
      </Form.Item>
      {connect ? <Form.Item key={kind} preserve={false} name="target" label={'终点 · ' + model.types[link?.to ?? ''].name}
        extra={!targets.length && '请先创建对应类型的终点实例'} rules={[{ required: true, message: '请选择终点实例' }]}>
        <Select showSearch={{ optionFilterProp: 'label' }} options={targets.map(t => ({ value: t.key, label: t.title + ' · ' + t.key }))} />
      </Form.Item> : <>
        <Form.Item name="key" label="实例编号" rules={[{ required: true, pattern: /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/, message: '以字母或数字开头，限字母、数字、点、横线和下划线，最多 80 位' }]}>
          <Input disabled={saving || mode === 'edit'} placeholder="例如 PRJ-001，保存后不可修改" />
        </Form.Item>
        <Form.Item name="title" label="实例名称" rules={[{ required: true, whitespace: true, message: '请填写实例名称' }]}>
          <Input maxLength={120} />
        </Form.Item>
      </>}
      {Object.entries(fields).map(([key, spec]) => {
        const type = spec.replace(/\?$/, '');
        const required = !spec.endsWith('?');
        const isBool = type === 'boolean';
        return <Form.Item key={kind + ':' + key} preserve={false} name={['values', key]} label={key}
          extra={type === 'instant' ? '按浏览器所在时区输入，保存为 UTC 时间' : undefined}
          getValueProps={isBool ? value => ({ value: value === undefined || value === null ? undefined : value ? 'yes' : 'no' }) : undefined}
          normalize={isBool ? v => v === undefined || v === null ? undefined : v === 'yes' : undefined}
          rules={[{ required, message: '请填写 ' + key }, {
            validator: async (_, value) => {
              if (type === 'integer' && value !== undefined && value !== null && !Number.isSafeInteger(value)) throw new Error('请输入有效整数');
            },
          }]}>
          {control(type, key === 'role' ? link?.allowedRoles : undefined)}
        </Form.Item>;
      })}
      {error && <Alert showIcon type="error" title={error} />}
    </Form>
  </Modal>;
}
