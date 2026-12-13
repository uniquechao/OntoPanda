import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Drawer,
  Dropdown,
  Flex,
  Form,
  Input,
  Result,
  Row,
  Space,
  Table,
  Tabs,
  Tag,
  Timeline,
  Tree,
  Typography,
  Select,
} from 'antd';
import type { TableColumnsType, TreeDataNode } from 'antd';
import { DownOutlined, LockOutlined, PlusOutlined } from '@ant-design/icons';
import Members from './Members';
import BulkActions from './BulkActions';
import ListPanel from '@/components/ListPanel';
import { ApiError, directoryClient } from '../ontology/api';
import { encryptPasswordEnvelope } from '@/utils/crypto';
import type { DirectoryPage, DirectoryQuery, DirectoryCommand } from '../../../generated/directory/service/v1';
import { Fields, available, choices, kinds, labels, type Item } from './Fields';

type Node = Item & { children?: Node[] };
function nested(items: Item[], parent = ''): Node[] {
  return items
    .filter((x) => (x.parent || '') === parent || (!parent && x.parent && !items.some((p) => p.id === x.parent)))
    .map((x) => {
      const children = nested(items, x.id);
      return children.length ? { ...x, children } : x;
    });
}
function tree(rows: Node[]): TreeDataNode[] {
  return rows.map((x) => ({ key: x.id!, title: x.name, children: x.children && tree(x.children) }));
}
function errorText(err: unknown) {
  return err instanceof ApiError ? err.message : '操作未完成，请重试';
}
const active = (x: Item) => ['NORMAL', 'ON'].includes(x.status ?? '');
const status = (x: Item) => <Tag color={active(x) ? 'success' : 'default'}>{labels[x.status!] ?? x.status}</Tag>;

export default function Management({ resource, token }: { resource: string; token: string }) {
  const { message, modal } = App.useApp();
  const [form] = Form.useForm();
  const [data, show] = useState<DirectoryPage>();
  const [error, fail] = useState('');
  const [branch, searchTree] = useState('');
  const [busy, wait] = useState(true);
  const [selected, select] = useState<Item[]>([]);
  const [saving, save] = useState(false);
  const [version, refresh] = useState(0);
  const [params, set] = useState<Partial<DirectoryQuery>>({ page: 1, size: 20 });
  const [panel, open] = useState<{ row: Item; action: string; page?: DirectoryPage }>();
  const sequence = useRef(0);
  const user = resource === 'users',
    menu = resource === 'menus',
    org = resource === 'org-units',
    role = resource === 'roles',
    perm = resource === 'permissions';
  const title = labels[resource];
  const options = data?.options ?? [];
  const manager = !!data?.actions?.includes('create');
  const left = (user && manager) || org || perm;
  const group = perm ? 'groups' : 'org-units';
  const client = directoryClient(token);
  const filter = (next: Partial<DirectoryQuery>) => {
    select([]);
    set({ ...params, page: 1, ...next });
  };
  const reload = () => {
    select([]);
    refresh((v) => v + 1);
    if (resource === 'menus') window.dispatchEvent(new Event('directory-navigation'));
  };
  const row = panel?.row ?? {};
  const action = panel?.action ?? '';
  const editing = !!panel && action !== 'detail';
  const dirty = useRef(false);
  const lookup = (key: string, id?: string) => options.find((x) => x.kind === key && x.id === id)?.name ?? '—';
  const names = (key: string, list?: string[]) => list?.map((id) => lookup(key, id)).join('、') || '—';
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () => {
        wait(true);
        directoryClient(token)
          .Search({ resource, descendants: true, ...params } as DirectoryQuery)
          .then((page) => {
            if (current) {
              show(page);
              fail('');
            }
          })
          .catch((err) => {
            if (current) {
              show(undefined);
              open(undefined);
              fail(errorText(err));
            }
          })
          .finally(() => {
            if (current) wait(false);
          });
      },
      params.search ? 220 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [params, resource, version, token]);
  function close() {
    sequence.current++;
    dirty.current = false;
    open(undefined);
  }
  function cancel() {
    if (dirty.current)
      modal.confirm({ title: '丢弃未保存的修改？', okText: '丢弃', cancelText: '继续编辑', onOk: close });
    else close();
  }
  async function inspect(action: string, item: Item = {}) {
    const seq = ++sequence.current;
    try {
      const page = item.id ? await client.Search({ resource, id: item.id } as DirectoryQuery) : undefined;
      if (sequence.current !== seq) return;
      const current = page?.items?.[0] ?? {
        kind: org ? 'DEPARTMENT' : menu ? 'MENU' : undefined,
        parent: !user ? params.parent : undefined,
        rank: 0,
        scope: 'SELF',
        ...item,
      };
      if (action === 'status' || action === 'delete')
        return void submit(action, current, { id: current.id, revision: current.revision });
      dirty.current = false;
      open({ action, row: current, page });
    } catch (e) {
      void message.error(errorText(e));
    }
  }
  async function submit(
    action: string,
    current: Item,
    fields: Item & { password?: string; primary?: string; secondary?: string[] },
  ) {
    save(true);
    try {
      const { password, primary, secondary, ...values } = fields;
      const item: Item = { ...values, id: current.id, revision: current.revision };
      if (primary) item.units = [primary, ...(secondary ?? [])];
      const input = {
        resource,
        action,
        item,
        password: password ? await encryptPasswordEnvelope(password) : undefined,
        requestId: crypto.randomUUID(),
        preview: true,
      } as DirectoryCommand;
      const preview = await client.Change(input);
      const yes = await modal.confirm({
        title:
          '确认' + (action === 'status' ? (active(current) ? '停用' : '启用') : labels[action]) + title + '？',
        content: preview.impact,
        okButtonProps: { danger: action === 'delete' || (action === 'status' && active(current)) },
        okText: '确认',
        cancelText: '取消',
      });
      if (!yes) return;
      await client.Change({ ...input, preview: false, expected: preview.revision });
      close();
      void message.success(
        title + '已' + (action === 'status' ? (active(current) ? '停用' : '启用') : labels[action]),
      );
      select([]);
      if (menu) window.dispatchEvent(new Event('directory-navigation'));
      if (action === 'delete' && data?.items?.length === 1) filter({ page: Math.max(1, (params.page ?? 1) - 1) });
      else refresh((x) => x + 1);
    } catch (e) {
      void message.error(errorText(e));
    } finally {
      save(false);
    }
  }
  const columns: TableColumnsType<Node> = [
    {
      title: user ? '姓名' : title + '名称',
      width: menu ? 320 : 184,
      render: (_, x) => (
        <Space size={4}>
          <Button type="link" style={{ paddingInline: 0 }} onClick={() => inspect('detail', x)}>
            {x.name || x.code}
          </Button>
          {manager && x.locked && <LockOutlined title="受保护记录" />}
        </Space>
      ),
    },
    { title: user ? '登录账号' : '唯一标识', dataIndex: 'code', width: 176, ellipsis: true },
  ];
  if (user && manager)
    columns.push(
      { title: '主组织', width: 146, render: (_, x) => lookup('org-units', x.units?.[0]) },
      { title: '角色', width: 210, render: (_, x) => names('roles', x.roles) },
    );
  if (org)
    columns.push(
      { title: '上级组织', width: 148, render: (_, x) => lookup('org-units', x.parent) },
      { title: '负责人', width: 120, render: (_, x) => lookup('users', x.leader) },
    );
  if (menu || org || role)
    columns.push({ title: '类型', width: 105, render: (_, x) => labels[x.kind!] ?? x.kind });
  if (role)
    columns.push(
      { title: '数据范围', width: 138, render: (_, x) => labels[x.scope!] ?? '未设置' },
      { title: '权限数', width: 80, render: (_, x) => x.permissions?.length ?? 0 },
    );
  if (perm)
    columns.push(
      { title: '所属分组', width: 146, render: (_, x) => lookup('groups', x.parent) },
      {
        title: '菜单 / 接口',
        width: 102,
        render: (_, x) => (x.menus?.length ?? 0) + ' / ' + (x.apis?.length ?? 0),
      },
    );
  if (menu)
    columns.push(
      { title: '路径', dataIndex: 'path', width: 198, ellipsis: true },
      { title: '排序', width: 72, render: (_, x) => x.rank ?? 0 },
      { title: '导航', width: 85, render: (_, x) => (x.hidden ? '隐藏' : '显示') },
    );
  if (!user && !menu)
    columns.push({ title: perm ? '关联角色' : '成员数', width: 93, render: (_, x) => x.members ?? 0 });
  if (!menu && manager)
    columns.push({
      title: '更新时间',
      width: 170,
      render: (_, x) => (x.updated ? new Date(x.updated).toLocaleString() : '—'),
    });
  columns.push(
    { title: '状态', width: 96, render: (_, x) => status(x) },
    {
      title: '操作',
      width: 154,
      fixed: 'end',
      render: (_, x) => {
        if (x.locked || (!manager && !data?.actions?.includes('profile')) || (perm && x.code?.startsWith('sys:')))
          return (
            <Button type="link" size="small" onClick={() => inspect('detail', x)}>
              查看
            </Button>
          );
        return (
          <Space size={4}>
            <Button
              type="link"
              size="small"
              disabled={saving}
              onClick={() => inspect(manager ? 'update' : 'profile', x)}
            >
              {role ? '编辑授权' : '编辑'}
            </Button>
            {manager && (
              <Dropdown
                trigger={['click']}
                menu={{
                  onClick: ({ key }) => (key === 'child' ? inspect('create', { parent: x.id }) : inspect(key, x)),
                  items: [
                    ...(org || (menu && x.kind === 'CATALOG') ? [{ key: 'child', label: '新增下级' }] : []),
                    ...(user ? [{ key: 'reset', label: '重置密码' }] : []),
                    { key: 'status', label: active(x) ? '停用' : '启用' },
                    { key: 'delete', label: '删除', danger: true, disabled: active(x) },
                  ],
                }}
              >
                <Button type="link" size="small" disabled={saving}>
                  更多
                  <DownOutlined />
                </Button>
              </Dropdown>
            )}
          </Space>
        );
      },
    },
  );
  const links = options.filter((x) => perm && x.kind === 'roles' && x.permissions?.includes(row.id!));
  const detail = (
    <Descriptions
      column={1}
      bordered
      size="small"
      items={[
        { label: '名称', children: row.name },
        { label: '标识', children: <Typography.Text copyable>{row.code}</Typography.Text> },
        { label: '状态', children: status(row) },
        ...(!manager
          ? []
          : [
              ...(user
                ? [
                    { label: '手机', children: row.mobile || '—' },
                    { label: '邮箱', children: row.email || '—' },
                    { label: '所属组织', children: names('org-units', row.units) },
                    { label: '角色', children: names('roles', row.roles) },
                  ]
                : []),
              ...(org
                ? [
                    { label: '负责人', children: lookup('users', row.leader) },
                    { label: '上级组织', children: lookup('org-units', row.parent) },
                  ]
                : []),
              ...(role
                ? [
                    { label: '范围', children: labels[row.scope!] },
                    { label: '指定组织', children: names('org-units', row.units) },
                    { label: '权限', children: names('permissions', row.permissions) },
                  ]
                : []),
              ...(menu
                ? [
                    { label: '路径', children: row.path },
                    { label: '图标', children: row.icon },
                  ]
                : []),
              ...(perm
                ? [
                    { label: '菜单', children: names('menus', row.menus) },
                    { label: '接口', children: names('apis', row.apis) },
                  ]
                : []),
              { label: '说明', children: row.description || '—' },
              { label: '引用提示', children: row.reasons?.join('、') || '—' },
              { label: '更新时间', children: row.updated ? new Date(row.updated).toLocaleString() : '—' },
            ]),
      ].map((v, i) => ({ ...v, key: String(i) }))}
    />
  );
  const history = panel?.page?.history;
  const rows = data?.items ?? [];
  if (error)
    return (
      <Result status="warning" title={error} extra={<Button onClick={() => refresh((x) => x + 1)}>重试</Button>} />
    );
  return (
    <Row gutter={[12, 12]}>
      {left && (
        <Col xs={24} lg={5}>
          <Card
            size="small"
            title={perm ? '权限分组' : '组织架构'}
            styles={{ body: { maxHeight: '62vh', overflow: 'auto' } }}
          >
            <Input
              allowClear
              placeholder={perm ? '搜索权限分组' : '搜索组织'}
              style={{ marginBottom: 8 }}
              value={branch}
              onChange={(e) => searchTree(e.target.value)}
            />
            <Tree
              key={options.length + branch}
              blockNode
              defaultExpandAll
              selectedKeys={[params.parent || 'root']}
              treeData={[
                {
                  key: 'root',
                  title: perm ? '全部分组' : '全部组织',
                  children: tree(
                    nested(options.filter((x) => x.kind === group && (x.name ?? '').includes(branch))),
                  ),
                },
              ]}
              onSelect={(keys) => filter({ parent: keys[0] && keys[0] !== 'root' ? String(keys[0]) : undefined })}
            />
          </Card>
        </Col>
      )}
      <Col xs={24} lg={left ? 19 : 24}>
        <ListPanel
          query={params.search ?? ''}
          onQuery={(search) => filter({ search })}
          refresh={reload}
          filters={
            <>
              <Select
                aria-label="筛选状态"
                style={{ width: 112 }}
                placeholder="全部状态"
                allowClear
                value={params.status}
                onChange={(status) => filter({ status })}
                options={choices(
                  user ? ['NORMAL', 'DISABLED', 'PENDING', 'LOCKED', 'EXPIRED', 'CLOSED'] : ['ON', 'OFF'],
                )}
              />
              {(kinds[resource] || (user && manager)) && (
                <Select
                  aria-label="筛选分类"
                  style={{ width: 136 }}
                  placeholder={user ? '全部角色' : role ? '数据范围' : '全部类型'}
                  allowClear
                  value={params.filter}
                  onChange={(value) => filter({ filter: value })}
                  options={
                    user
                      ? available(options, 'roles').map((x) => ({ ...x, disabled: false }))
                      : choices(kinds[resource])
                  }
                />
              )}
              <Button
                onClick={() =>
                  filter({ page: 1, search: undefined, parent: undefined, status: undefined, filter: undefined })
                }
              >
                重置
              </Button>
            </>
          }
          actions={
            manager && (
              <Flex wrap gap={8}>
                <BulkActions
                  resource={resource}
                  token={token}
                  params={params}
                  options={options}
                  selected={selected}
                  refresh={reload}
                />
                <Button type="primary" icon={<PlusOutlined />} onClick={() => inspect('create')}>
                  新增{title}
                </Button>
              </Flex>
            )
          }
        >
          <Table<Node>
            size="small"
            rowSelection={
              manager
                ? {
                    selectedRowKeys: selected.map((x) => x.id ?? ''),
                    onChange: (_, rows) => select(rows),
                    getCheckboxProps: (x) => ({ disabled: x.locked || (perm && x.code?.startsWith('sys:')) }),
                  }
                : undefined
            }
            rowKey="id"
            scroll={{ x: columns.reduce((n, x) => n + Number(x.width), 0) }}
            loading={busy}
            columns={columns}
            dataSource={menu ? nested(rows) : rows}
            pagination={
              menu
                ? false
                : {
                    current: params.page,
                    pageSize: params.size,
                    total: data?.total ?? 0,
                    showSizeChanger: true,
                    showTotal: (n) => '共 ' + n + ' 条',
                    onChange: (page, size) => filter({ page, size }),
                  }
            }
          />
        </ListPanel>
      </Col>
      <Drawer
        destroyOnHidden
        open={!!panel}
        title={
          editing ? labels[action] + (action === 'reset' || action === 'profile' ? '' : title) : title + '详情'
        }
        size={540}
        onClose={cancel}
        mask={{ closable: !saving }}
        extra={
          editing && (
            <Space>
              <Button onClick={cancel} disabled={saving}>
                取消
              </Button>
              <Button type="primary" loading={saving} onClick={() => form.submit()}>
                保存
              </Button>
            </Space>
          )
        }
      >
        {editing ? (
          <Form
            layout="vertical"
            form={form}
            clearOnDestroy
            onValuesChange={() => {
              dirty.current = true;
            }}
            initialValues={{ ...row, primary: row.units?.[0] ?? params.parent, secondary: row.units?.slice(1) }}
            onFinish={(values) => submit(action, row, values)}
          >
            <Fields resource={resource} action={action} row={row} options={options} />
          </Form>
        ) : (
          <Flex vertical gap={12}>
            {manager && row.locked && <Alert type="info" title="受保护记录，仅支持查看" showIcon />}
            <Tabs
              items={[
                { key: 'general', label: '基本信息', children: detail },
                ...(manager && (user || role)
                  ? [
                      {
                        key: 'grants',
                        label: '有效权限',
                        children: row.grants?.length ? (
                          <Flex vertical gap={8}>
                            {row.grants.map((x) => (
                              <Typography.Text key={x}>{x}</Typography.Text>
                            ))}
                          </Flex>
                        ) : (
                          '暂无授权'
                        ),
                      },
                    ]
                  : []),
                ...(role || org || perm
                  ? [
                      {
                        key: 'members',
                        label: perm ? '关联角色' : '成员',
                        children: perm ? (
                          links.map((x) => x.name).join('、') || '暂无关联'
                        ) : (
                          <Members
                            row={row}
                            resource={resource}
                            token={token}
                            users={options.filter((x) => x.kind === 'users')}
                            refresh={reload}
                          />
                        ),
                      },
                    ]
                  : []),
                ...(manager
                  ? [
                      {
                        key: 'history',
                        label: '变更记录',
                        children: history?.length ? (
                          <Timeline
                            items={history.map((h) => ({
                              content: (
                                <>
                                  {h.summary}
                                  <br />
                                  <Typography.Text type="secondary">
                                    账号 #{h.actor} · {h.time}
                                  </Typography.Text>
                                </>
                              ),
                            }))}
                          />
                        ) : (
                          '暂无变更'
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </Flex>
        )}
      </Drawer>
    </Row>
  );
}
