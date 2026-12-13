import { useState } from 'react';
import { App, Button, Flex, Select, Table, Tag } from 'antd';
import { ApiError, directoryClient } from '../ontology/api';
import type { DirectoryCommand, DirectoryQuery } from '../../../generated/directory/service/v1';
import type { Item } from './Fields';

type Props = { resource: string; token: string; row: Item; users: Item[]; refresh: () => void };
export default function Members({ resource, token, row, users, refresh }: Props) {
  const [target, pick] = useState<string>();
  const [busy, wait] = useState(false);
  const { modal, message } = App.useApp();
  const role = resource === 'roles';
  const client = directoryClient(token);
  const members = users.filter((x) => (role ? x.roles : x.units)?.includes(row.id ?? ''));
  const choices = users.filter((x) => !members.includes(x) && !x.locked && x.status === 'NORMAL');
  async function assign(userId: string, add: boolean) {
    if (!row.id) return;
    wait(true);
    try {
      const { items } = await client.Search({ resource: 'users', id: userId } as DirectoryQuery);
      const u = items?.[0];
      if (!u) throw Error();
      const key = role ? 'roles' : 'units';
      const current = u[key] ?? [];
      const next = add ? Array.from(new Set([...current, row.id])) : current.filter((id) => id !== row.id);
      const cmd = {
        resource: 'users',
        action: 'update',
        requestId: crypto.randomUUID(),
        item: { ...u, [key]: next },
      } as DirectoryCommand;
      const preview = await client.Change({ ...cmd, preview: true });
      const ok = await modal.confirm({
        title: (add ? '加入' : '移出') + '「' + row.name + '」？',
        content: preview.impact,
        okText: '确认',
        cancelText: '取消',
      });
      if (!ok) return;
      await client.Change({ ...cmd, expected: preview.revision });
      void message.success('成员关系已更新');
      pick(undefined);
      refresh();
    } catch (e) {
      void message.error(e instanceof ApiError ? e.message : '未能更新成员，请刷新后重试');
    } finally {
      wait(false);
    }
  }
  const editable = !row.locked && row.status === 'ON';
  return (
    <Flex vertical gap={12}>
      {editable && (
        <Flex gap={8}>
          <Select
            style={{ flex: 1, minWidth: 0 }}
            placeholder="按姓名或账号选择成员"
            value={target}
            onChange={pick}
            allowClear
            showSearch={{ optionFilterProp: 'label' }}
            options={choices.map((x) => ({ value: x.id, label: x.name + ' · ' + x.code }))}
          />
          <Button type="primary" disabled={!target} loading={busy} onClick={() => target && assign(target, true)}>
            {role ? '分配角色' : '添加兼属'}
          </Button>
        </Flex>
      )}
      <Table<Item>
        rowKey="id"
        size="small"
        dataSource={members}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        columns={[
          { title: '姓名', dataIndex: 'name' },
          { title: '账号', dataIndex: 'code' },
          {
            title: '成员关系',
            render: (_, x) =>
              !role && x.units?.[0] === row.id ? (
                <Tag>主组织</Tag>
              ) : (
                <Button
                  type="link"
                  size="small"
                  disabled={busy || !!row.locked || !!x.locked}
                  onClick={() => x.id && assign(x.id, false)}
                >
                  移出
                </Button>
              ),
          },
        ]}
      />
    </Flex>
  );
}
