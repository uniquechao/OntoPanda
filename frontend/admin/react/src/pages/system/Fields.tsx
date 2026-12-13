import { Alert, Form, Input, InputNumber, Select, Switch } from 'antd';
import type { DirectoryItem } from '../../../generated/directory/service/v1';

export type Item = Partial<DirectoryItem>;
export const labels: Record<string, string> = {
  'org-units': '组织',
  users: '用户',
  roles: '角色',
  menus: '菜单',
  permissions: '权限',
  COMPANY: '公司',
  DEPARTMENT: '部门',
  TEAM: '团队',
  PROJECT: '项目组',
  DIVISION: '事业部',
  BRANCH: '分支机构',
  SUBSIDIARY: '子公司',
  REGION: '区域',
  COMMITTEE: '委员会',
  OTHER: '其他',
  SYSTEM: '平台角色',
  TENANT: '租户角色',
  TEMPLATE: '角色模板',
  CATALOG: '目录',
  MENU: '页面',
  BUTTON: '操作',
  SELF: '仅本人',
  UNIT_ONLY: '本组织',
  UNIT_AND_CHILD: '本组织及下级',
  SELECTED_UNITS: '指定组织',
  ALL: '全部组织',
  NORMAL: '正常',
  ON: '启用',
  DISABLED: '已停用',
  OFF: '已停用',
  LOCKED: '已锁定',
  PENDING: '待激活',
  CLOSED: '已注销',
  EXPIRED: '已过期',
  create: '新增',
  update: '编辑',
  profile: '编辑姓名',
  reset: '重置密码',
  status: '切换状态',
  delete: '删除',
  detail: '详情',
};
export const kinds: Record<string, string[]> = {
  'org-units': [
    'COMPANY',
    'DEPARTMENT',
    'TEAM',
    'PROJECT',
    'DIVISION',
    'BRANCH',
    'SUBSIDIARY',
    'REGION',
    'COMMITTEE',
    'OTHER',
  ],
  menus: ['CATALOG', 'MENU', 'BUTTON'],
  roles: ['SELF', 'UNIT_ONLY', 'UNIT_AND_CHILD', 'SELECTED_UNITS', 'ALL'],
};
const paths = {
  '/ontology/model': '本体模型',
  '/ontology/instances': '实例中心',
  '/ontology/studio': '建模中心',
  '/developer/templates': '页面模板',
  '/developer/components': '组件规范',
  '/developer/markdown': 'Markdown 编辑器',
  '/developer/icons': '图标库',
  '/developer/brand': '品牌设计',
};
export function choices(keys: string[]) {
  return keys.map((value) => ({ value, label: labels[value] ?? value }));
}
export function available(options: Item[], key: string) {
  return options
    .filter((x) => x.kind === key)
    .map((x) => ({
      value: x.id ?? '',
      label: x.name + (x.code && x.kind !== 'apis' ? ' · ' + x.code : ''),
      disabled:
        ['OFF', 'DISABLED'].includes(x.status ?? '') || !!(x.locked && ['roles', 'permissions'].includes(key)),
    }));
}

export function Fields({
  resource,
  action,
  row,
  options,
}: {
  resource: string;
  action: string;
  row: Item;
  options: Item[];
}) {
  const form = Form.useFormInstance();
  const kind = Form.useWatch('kind', form) ?? row.kind;
  const scope = Form.useWatch('scope', form) ?? row.scope;
  const required = [{ required: true, message: '请填写或选择此项' }];
  const user = resource === 'users';
  const org = resource === 'org-units';
  const role = resource === 'roles';
  const menu = resource === 'menus';
  const related = (name: string, label: string, key: string, multiple = false, must = false) => (
    <Form.Item name={name} label={label} rules={must ? required : []}>
      <Select
        allowClear
        showSearch={{ optionFilterProp: 'label' }}
        placeholder={'选择' + label}
        mode={multiple ? 'multiple' : undefined}
        options={available(
          options.filter((x) => key !== resource || x.id !== row.id),
          key,
        )}
      />
    </Form.Item>
  );
  const password = (
    <Form.Item
      name="password"
      label="新密码"
      rules={[...required, { min: 12, max: 72, message: '使用 12 至 72 个字符' }]}
      extra="建议混合大小写字母、数字和特殊字符。请通过安全渠道交付。"
    >
      <Input.Password autoComplete="new-password" />
    </Form.Item>
  );
  const name = (
    <Form.Item
      name="name"
      label={user ? '姓名' : labels[resource] + '名称'}
      rules={[{ required: true, whitespace: true, message: '请填写名称' }]}
    >
      <Input maxLength={60} />
    </Form.Item>
  );
  if (action === 'profile') return name;
  if (action === 'reset') return password;
  return (
    <>
      {name}
      <Form.Item
        name="code"
        label={user ? '登录账号' : '唯一标识'}
        rules={[
          ...required,
          {
            pattern: /^[a-zA-Z][a-zA-Z0-9_.:-]{1,62}$/,
            message: '以字母开头，支持字母、数字、点、冒号、下划线与短横线',
          },
        ]}
      >
        <Input disabled={!!row.id} maxLength={63} placeholder={user ? '例如 zhang.ning' : '创建后不可修改'} />
      </Form.Item>
      {user && (
        <>
          {related('primary', '主组织', 'org-units', false, true)}
          {related('secondary', '兼属组织', 'org-units', true)}
          {related('roles', '分配角色', 'roles', true, true)}
          <Form.Item name="email" label="邮箱" rules={[{ type: 'email', message: '邮箱格式不正确' }]}>
            <Input autoComplete="off" />
          </Form.Item>
          <Form.Item name="mobile" label="手机">
            <Input maxLength={24} autoComplete="off" />
          </Form.Item>
          {action === 'create' && password}
        </>
      )}
      {(org || menu) && (
        <>
          <Form.Item name="kind" label="类型" rules={required}>
            <Select options={choices(kinds[resource])} />
          </Form.Item>
          {related('parent', org ? '上级组织' : '上级菜单', resource)}
          {org && related('leader', '负责人', 'users')}
          <Form.Item name="rank" label="显示顺序">
            <InputNumber min={0} max={99999} precision={0} />
          </Form.Item>
        </>
      )}
      {role && (
        <>
          {related('permissions', '授予权限', 'permissions', true)}
          <Form.Item name="scope" label="数据范围" rules={required}>
            <Select options={choices(kinds.roles)} />
          </Form.Item>
          {scope === 'SELECTED_UNITS' && related('units', '指定组织', 'org-units', true, true)}
          <Alert type="info" showIcon title="登录需要后台访问权限。查看与维护资料分别按对应权限的组织范围计算。" />
        </>
      )}
      {menu && (
        <>
          {kind === 'MENU' && (
            <Form.Item name="path" label="已注册页面" rules={required}>
              <Select options={Object.entries(paths).map(([value, label]) => ({ value, label }))} />
            </Form.Item>
          )}
          <Form.Item name="icon" label="图标">
            <Input placeholder="lucide:boxes" />
          </Form.Item>
          <Form.Item name="hidden" label="从导航隐藏" valuePropName="checked">
            <Switch />
          </Form.Item>
        </>
      )}
      {resource === 'permissions' && (
        <>
          {related('parent', '所属分组', 'groups', false, true)}
          {related('menus', '关联菜单', 'menus', true)}
          {related('apis', '关联接口', 'apis', true)}
          <Alert type="info" showIcon title="资源绑定记录权限关系。接口仍须通过对应的服务端鉴权。" />
        </>
      )}
      {!menu && (
        <Form.Item name="description" label="说明">
          <Input.TextArea rows={3} maxLength={500} showCount />
        </Form.Item>
      )}
    </>
  );
}
