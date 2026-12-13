import { useState } from 'react';
import {
  Alert,
  App,
  Button,
  Drawer,
  Dropdown,
  Flex,
  Progress,
  Select,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd';
import { DownloadOutlined, MoreOutlined, UploadOutlined } from '@ant-design/icons';
import { ApiError, directoryClient } from '../ontology/api';
import { encryptPasswordEnvelope } from '@/utils/crypto';
import { available, labels, type Item } from './Fields';
import type { DirectoryCommand, DirectoryQuery, WorkbookRequest } from '../../../generated/directory/service/v1';

type Job = {
  key: string;
  row: Item;
  item: Item;
  action: string;
  error?: string;
  done?: boolean;
  password?: string;
};
type Props = {
  resource: string;
  token: string;
  params: Partial<DirectoryQuery>;
  options: Item[];
  selected: Item[];
  refresh: () => void;
};
const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : '请求未完成，请刷新核对');
const tasks: Record<string, string> = {
  import: 'Excel 导入',
  enable: '批量启用',
  disable: '批量停用',
  remove: '批量删除',
  assign: '追加角色',
  move: '调整主组织',
  copy: '批量复制角色',
};

export default function BulkActions({ resource, token, params, options, selected, refresh }: Props) {
  const { message, modal } = App.useApp();
  const [mode, setMode] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<string>();
  const [progress, setProgress] = useState(0);
  const client = directoryClient(token);
  const user = resource === 'users';
  const importing = mode === 'import';
  const relative = mode === 'move' || mode === 'assign';
  const candidates = jobs.filter((x) => !x.done && !x.error);
  function prepare(task: string, rows: Item[]) {
    setMode(task);
    setTarget(undefined);
    setProgress(0);
    setJobs(
      rows.map((row) => {
        const active = row.status === 'ON' || row.status === 'NORMAL';
        let error = task === 'import' ? row.reasons?.join('，') : undefined;
        let item: Item = { id: row.id, revision: row.revision };
        let action = 'status';
        if (task === 'import') {
          action = 'create';
          item = { ...row, updated: undefined, reasons: undefined };
        } else if (task === 'copy') {
          item = {
            name: row.name + ' 副本',
            code: row.code + '.copy',
            scope: row.scope,
            units: row.units,
            permissions: row.permissions,
            description: row.description,
          };
          action = 'create';
        } else if (task === 'assign' || task === 'move') {
          action = 'update';
        } else if (task === 'remove') {
          action = 'delete';
          if (active) error = '请先停用';
        } else if ((task === 'enable') === active) error = '状态无须改变';
        return { key: crypto.randomUUID(), row, item, action, error };
      }),
    );
  }
  async function workbook(action: string, file?: File) {
    setBusy(true);
    try {
      if (file && file.size > 512 * 1024) throw new ApiError(400, 'size', '文件请控制在 512 KB 以内');
      let encoded = '';
      if (file) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        for (let i = 0; i < bytes.length; i += 8192)
          encoded += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      const result = await client.Workbook({
        query: { resource, ...params, descendants: true },
        action,
        file: encoded ? btoa(encoded) : undefined,
      } as WorkbookRequest);
      if (action === 'import') {
        prepare(action, result.rows ?? []);
        return;
      }
      if (!result.file) throw Error();
      const href = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(result.file), (ch) => ch.charCodeAt(0))], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      const link = document.createElement('a');
      link.href = href;
      link.download = labels[resource] + (action === 'template' ? '导入模板' : '清单') + '.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 2000);
      void message.success(action === 'template' ? '已生成导入模板' : '已导出 ' + (result.total ?? 0) + ' 条记录');
    } catch (e) {
      void message.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function execute() {
    const ok = await modal.confirm({
      title: '确认' + tasks[mode] + '？',
      content: '本次处理 ' + candidates.length + ' 条，逐条校验并独立保存。失败项保留原因，已完成项不会重复执行。',
      okText: '确认执行',
      cancelText: '取消',
      okButtonProps: { danger: mode === 'remove' },
    });
    if (!ok) return;
    setBusy(true);
    const current = [...jobs];
    let completed = 0;
    try {
      for (const job of candidates) {
        try {
          let item = job.item;
          if (relative && target) {
            const x = job.row;
            const units =
              mode === 'move' ? [target, ...(x.units ?? []).slice(1).filter((id) => id !== target)] : x.units;
            const roles = mode === 'assign' ? Array.from(new Set([...(x.roles ?? []), target])) : x.roles;
            item = { ...x, units, roles };
          }
          if (importing && user && !job.password)
            job.password = await encryptPasswordEnvelope('Aa9!' + crypto.randomUUID());
          const cmd = {
            resource,
            item,
            requestId: job.key,
            action: job.action,
            reason: importing ? 'Excel 导入' : '批量操作',
            password: job.password,
          } as DirectoryCommand;
          const preview = await client.Change({ ...cmd, preview: true });
          await client.Change({ ...cmd, expected: preview.revision });
          job.done = true;
          completed++;
        } catch (e) {
          job.error = errorMessage(e);
        }
        setProgress((n) => n + 1);
        setJobs([...current]);
      }
      if (completed) refresh();
      if (completed === candidates.length) void message.success('已完成 ' + completed + ' 条');
      else void message.warning('已完成 ' + completed + ' 条，请查看失败原因');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dropdown
        trigger={['click']}
        disabled={busy}
        menu={{
          items: [
            { key: 'export', icon: <DownloadOutlined />, label: '导出筛选结果' },
            { key: 'template', icon: <DownloadOutlined />, label: '下载导入模板' },
            {
              key: 'import',
              label: (
                <Upload
                  accept=".xlsx"
                  showUploadList={false}
                  beforeUpload={(file) => {
                    void workbook('import', file);
                    return false;
                  }}
                >
                  <SpaceLabel />
                </Upload>
              ),
            },
            { type: 'divider' },
            ...[
              'enable',
              'disable',
              ...(user ? ['assign', 'move'] : []),
              ...(resource === 'roles' ? ['copy'] : []),
              'remove',
            ].map((key) => ({ key, label: tasks[key], disabled: !selected.length, danger: key === 'remove' })),
          ],
          onClick: ({ key }) => {
            if (key === 'export' || key === 'template') void workbook(key);
            else if (key !== 'import') prepare(key, selected);
          },
        }}
      >
        <Button loading={busy} icon={<MoreOutlined />}>
          {selected.length ? '已选 ' + selected.length + ' 项' : '批量操作'}
        </Button>
      </Dropdown>
      <Drawer
        title={tasks[mode]}
        size={680}
        open={!!mode}
        onClose={() => {
          if (!busy) {
            setMode('');
            setJobs([]);
          }
        }}
        closable={!busy}
        extra={
          <Button
            type="primary"
            disabled={!candidates.length || (relative && !target)}
            loading={busy}
            onClick={execute}
          >
            执行 {candidates.length} 条
          </Button>
        }
      >
        <Flex vertical gap={12}>
          {importing && (
            <Alert
              type="info"
              showIcon
              title="预检完成，仅新增记录，不覆盖现有标识"
              description={
                user
                  ? '导入账号默认停用。请重置密码并确认组织和角色后再启用。'
                  : '关联项需已存在。多个编码用逗号分隔。'
              }
            />
          )}
          {relative && (
            <Select
              showSearch={{ optionFilterProp: 'label' }}
              placeholder={mode === 'move' ? '选择新主组织' : '选择要追加的角色'}
              options={available(options, mode === 'move' ? 'org-units' : 'roles')}
              onChange={setTarget}
              disabled={busy || progress > 0}
              value={target}
            />
          )}
          <Typography.Text type="secondary">
            共 {jobs.length} 条 · 已完成 {jobs.filter((x) => x.done).length} 条 · 未通过{' '}
            {jobs.filter((x) => x.error).length} 条
          </Typography.Text>
          {busy && <Progress percent={Math.round((progress * 100) / Math.max(1, jobs.length))} />}
          <Table<Job>
            size="small"
            rowKey="key"
            dataSource={jobs}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            scroll={{ x: 520 }}
            columns={[
              ...(importing ? [{ title: '行', width: 55, render: (_: unknown, x: Job) => x.row.updated }] : []),
              { title: '名称', width: 132, render: (_, x) => x.item.name ?? x.row.name },
              { title: '标识', width: 160, render: (_, x) => x.item.code ?? x.row.code },
              {
                title: '处理结果',
                render: (_, x) =>
                  x.error ? (
                    <Typography.Text type="danger">{x.error}</Typography.Text>
                  ) : (
                    <Tag color={x.done ? 'success' : 'processing'}>{x.done ? '已完成' : '待执行'}</Tag>
                  ),
              },
            ]}
          />
          {jobs.some((x) => x.error) && (
            <Typography.Text type="secondary">
              修改文件中的错误行后重新导入。已创建的标识会在预检时跳过。
            </Typography.Text>
          )}
        </Flex>
      </Drawer>
    </>
  );
}
function SpaceLabel() {
  return (
    <span>
      <UploadOutlined /> 导入 Excel
    </span>
  );
}
