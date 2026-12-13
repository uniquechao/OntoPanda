import { useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Select, Table, Tag, Typography } from 'antd';
import ListPanel from '@/components/ListPanel';
import { directoryClient } from '../ontology/api';
import type { DirectoryPage, DirectoryQuery } from '../../../generated/directory/service/v1';
import { choices, labels, type Item } from './Fields';

const actions: Record<string, string> = { ...labels, template: '下载模板', import: '导入预检', export: '导出' };
const date = (row: Item) => (row.updated ? new Date(row.updated).toLocaleString() : '');
export default function Audit({ token }: { token: string }) {
  const [query, set] = useState<Partial<DirectoryQuery>>({ page: 1, size: 20 });
  const [page, show] = useState<DirectoryPage>();
  const [selected, open] = useState<Item>();
  const [failed, fail] = useState(false);
  const filter = (value: Partial<DirectoryQuery>) => set({ ...query, page: 1, ...value });
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () => {
        directoryClient(token)
          .Search({ ...query, resource: 'audit' } as DirectoryQuery)
          .then((result) => {
            if (active) {
              show(result);
              fail(false);
            }
          })
          .catch(() => {
            if (active) {
              fail(true);
              show(undefined);
              open(undefined);
            }
          });
      },
      query.search ? 220 : 0,
    );
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [token, query]);
  return (
    <ListPanel
      query={query.search ?? ''}
      onQuery={(search) => filter({ search })}
      refresh={() => set({ ...query })}
      placeholder="操作人、对象、请求编号"
      filters={
        <>
          <Select
            style={{ width: 130 }}
            aria-label="对象类型"
            allowClear
            placeholder="全部对象"
            options={choices(['users', 'org-units', 'roles', 'menus', 'permissions'])}
            value={query.filter}
            onChange={(value) => filter({ filter: value })}
          />
          <Select
            style={{ width: 140 }}
            aria-label="操作类型"
            allowClear
            placeholder="全部操作"
            options={[
              'create',
              'update',
              'status',
              'profile',
              'reset',
              'delete',
              'template',
              'import',
              'export',
            ].map((value) => ({ value, label: actions[value] }))}
            value={query.status}
            onChange={(status) => filter({ status })}
          />
          <Button onClick={() => set({ page: 1, size: query.size })}>重置</Button>
        </>
      }
    >
      {failed ? (
        <Alert type="error" title="无法读取审计记录，请确认访问权限后刷新" />
      ) : (
        <Table<Item>
          rowKey="id"
          size="small"
          loading={!page}
          dataSource={page?.items ?? []}
          scroll={{ x: 920 }}
          pagination={{
            total: page?.total ?? 0,
            current: query.page,
            pageSize: query.size,
            showTotal: (n) => '共 ' + n + ' 条',
            showSizeChanger: true,
            onChange: (page, size) => filter({ page, size }),
          }}
          columns={[
            {
              title: '操作时间',
              width: 190,
              render: (_, x) => (
                <Button type="link" size="small" onClick={() => open(x)}>
                  {date(x)}
                </Button>
              ),
            },
            { title: '操作人', width: 145, dataIndex: 'name' },
            { title: '对象', width: 130, render: (_, x) => labels[x.kind ?? ''] + ' · ' + x.code },
            {
              title: '动作',
              width: 118,
              render: (_, x) => (
                <Tag color={x.status === 'delete' ? 'red' : 'blue'}>{actions[x.status ?? '']}</Tag>
              ),
            },
            { title: '操作摘要', dataIndex: 'description' },
          ]}
        />
      )}
      <Drawer title="审计详情" open={!!selected} onClose={() => open(undefined)}>
        {selected && (
          <Descriptions
            column={1}
            size="small"
            bordered
            items={[
              { key: 'ts', label: '时间', children: date(selected) },
              { key: 'actor', label: '操作人', children: selected.name },
              { key: 'resource', label: '资源', children: labels[selected.kind ?? ''] + ' · ' + selected.code },
              { key: 'summary', label: '摘要', children: selected.description },
              {
                key: 'request',
                label: '请求编号',
                children: <Typography.Text copyable>{selected.id}</Typography.Text>,
              },
            ]}
          />
        )}
      </Drawer>
    </ListPanel>
  );
}
