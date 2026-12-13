import { useState } from 'react';
import { Button, Flex, Form, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tabs, Tag, Typography } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { keyRules, nameRules } from './graph';
import type { Entity, Edge, Field, Graph } from './graph';

const kinds = ['string', 'integer', 'boolean', 'date', 'instant'].map(value => ({ value, label: value }));

function FieldList() {
  return <Form.List name="fields" rules={[{
    validator: async (_, fields: Field[]) => {
      if (fields.some(f => f?.key === 'id')) throw new Error('id 为内置属性');
      if (new Set(fields.map(f => f?.key)).size !== fields.length) throw new Error('属性标识不能重复');
    },
  }]}>
    {(items, { add, remove }, { errors }) => <>
      <Typography.Title level={5}>属性 · {items.length}</Typography.Title>
      {items.map(({ key, name }) => <Flex key={key} gap={8} wrap align="start">
        <Form.Item style={{ flex: '1 1 160px' }} name={[name, 'key']} rules={keyRules}>
          <Input placeholder="属性标识" aria-label="属性标识" />
        </Form.Item>
        <Form.Item name={[name, 'kind']}><Select aria-label="属性类型" style={{ width: 115 }} options={kinds} /></Form.Item>
        <Form.Item name={[name, 'optional']} valuePropName="checked">
          <Switch checkedChildren="可选" unCheckedChildren="必填" aria-label="可选属性" />
        </Form.Item>
        <Button danger type="text" aria-label="移除属性" icon={<DeleteOutlined />} onClick={() => remove(name)} />
      </Flex>)}
      <Form.ErrorList errors={errors} />
      <Button type="dashed" block disabled={items.length >= 128} onClick={() => add({ kind: 'string', optional: false })} icon={<PlusOutlined />}>添加属性</Button>
    </>}
  </Form.List>;
}

type Dialog = { kind: '对象' | '关系'; item?: Entity | Edge };
export default function GraphEditor({ graph, update, readOnly }: {
  graph: Graph; update: (g: Graph) => void; readOnly: boolean;
}) {
  const [dialog, show] = useState<Dialog>();
  const options = graph.types.map(t => ({ label: t.name + ' · ' + t.key, value: t.key }));
  const isObject = dialog?.kind === '对象';
  function apply(value: Entity | Edge) {
    const original = dialog?.item;
    if ('fields' in value) {
      const types = original ? graph.types.map(t => t === original ? value : t) : [...graph.types, value];
      update({ ...graph, types });
    } else {
      const links = original ? graph.links.map(l => l === original ? value : l) : [...graph.links, value];
      update({ ...graph, links });
    }
    show(undefined);
  }
  function actions(item: Entity | Edge, remove: () => void, referenced = false) {
    return <Space>
      <Button type="link" onClick={() => show({ kind: 'fields' in item ? '对象' : '关系', item })}>{readOnly ? '查看详情' : '编辑'}</Button>
      {!readOnly && <Popconfirm title={'移除 ' + item.name + '？'} onConfirm={remove} disabled={referenced}>
        <Button danger type="text" disabled={referenced} title={referenced ? '请先移除引用该对象的关系' : undefined}>移除</Button>
      </Popconfirm>}
    </Space>;
  }
  return <>
    <Tabs items={[
      { key: 'objects', label: '对象类型 (' + graph.types.length + ')', children: <>
        {!readOnly && <Button icon={<PlusOutlined />} onClick={() => show({ kind: '对象' })}>添加对象</Button>}
        <Table<Entity> style={{ marginTop: 16 }} dataSource={graph.types} rowKey="key" scroll={{ x: 620 }} pagination={{ hideOnSinglePage: true }}
          columns={[
            { title: '名称', dataIndex: 'name', width: '24%' },
            { title: '对象标识', dataIndex: 'key', width: '24%' },
            { title: '属性', render: (_, t) => <Space wrap size={4}>
              {t.fields.slice(0, 3).map(f => <Tag key={f.key}>{f.key}</Tag>)}
              {t.fields.length > 3 && <Tag>+{t.fields.length - 3}</Tag>}
              {!t.fields.length && '—'}
            </Space> },
            { title: '操作', width: 166, render: (_, t) => actions(t,
              () => update({ ...graph, types: graph.types.filter(row => row !== t) }),
              graph.links.some(l => l.source === t.key || l.target === t.key)) },
          ]} />
      </> },
      { key: 'links', label: '关系 (' + graph.links.length + ')', children: <>
        {!readOnly && <Button disabled={!options.length} icon={<PlusOutlined />} onClick={() => show({ kind: '关系' })}>添加关系</Button>}
        <Table<Edge> style={{ marginTop: 16 }} dataSource={graph.links} rowKey="key" scroll={{ x: 620 }} pagination={{ hideOnSinglePage: true }}
          columns={[
            { title: '关系名称', dataIndex: 'name' }, { title: '关系标识', dataIndex: 'key' },
            { title: '起点 → 终点', render: (_, l) => <Space><Tag color="cyan">{l.source}</Tag>→<Tag color="blue">{l.target}</Tag></Space> },
            { title: '操作', width: 166, render: (_, l) => actions(l, () => update({ ...graph, links: graph.links.filter(row => row !== l) })) },
          ]} />
      </> },
    ]} />
    {dialog && <Modal open title={(readOnly ? '查看' : dialog.item ? '编辑' : '添加') + dialog.kind}
      width={660} onCancel={() => show(undefined)} mask={{ closable: false }}
      footer={readOnly ? null : <Space><Button onClick={() => show(undefined)}>取消</Button>
        <Button type="primary" htmlType="submit" form="graph-editor">应用修改</Button></Space>}>
      <Form<Entity | Edge> id="graph-editor" layout="vertical" disabled={readOnly} onFinish={apply}
        initialValues={dialog.item ?? (isObject ? { fields: [] } : {})}>
        <Form.Item name="name" label={dialog.kind + '名称'} rules={nameRules}><Input maxLength={80} /></Form.Item>
        <Form.Item name="key" label={dialog.kind + '标识'} rules={[...keyRules, {
          validator: async (_, key) => {
            if ((isObject ? graph.types : graph.links).some(t => t !== dialog.item && t.key === key)) throw new Error('标识重复');
          },
        }]}><Input disabled={readOnly || !!dialog.item} /></Form.Item>
        {isObject ? <FieldList /> : <>
          <Form.Item name="source" label="起点对象" rules={[{ required: true }]}><Select options={options} /></Form.Item>
          <Form.Item name="target" label="终点对象" rules={[{ required: true }]}><Select options={options} /></Form.Item>
        </>}
      </Form>
    </Modal>}
  </>;
}
