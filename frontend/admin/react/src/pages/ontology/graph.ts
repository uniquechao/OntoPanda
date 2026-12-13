import type { Model } from './api';

export type Field = { key: string; kind: string; optional: boolean };
export type Entity = { key: string; name: string; fields: Field[] };
export type Edge = { key: string; name: string; source: string; target: string };
export type Graph = { types: Entity[]; links: Edge[] };

export function editable(document: string): Graph {
  const model = JSON.parse(document) as Model;
  return {
    types: Object.entries(model.types).map(([key, type]) => ({
      key, name: type.name,
      fields: Object.entries(type.fields).map(([key, value]) => ({
        key, kind: value.replace(/\?$/, ''), optional: value.endsWith('?'),
      })),
    })),
    links: Object.entries(model.links).map(([key, link]) => ({
      key, name: link.name || key, source: link.from, target: link.to,
    })),
  };
}

export const keyRules = [
  { required: true, message: '请填写标识' },
  { pattern: /^(?!(?:constructor|prototype)$)[A-Za-z][A-Za-z0-9_]{0,62}$/, message: '以字母开头，限字母、数字或下划线，最多 63 位' },
];
export const nameRules = [{ required: true, whitespace: true, message: '请填写名称' }];

export const projectTemplate: Graph = {
  types: [
    { key: 'Project', name: '项目', fields: [
      { key: 'owner', kind: 'string', optional: true },
      { key: 'startDate', kind: 'date', optional: true },
    ] },
    { key: 'Task', name: '任务', fields: [
      { key: 'assignee', kind: 'string', optional: true },
      { key: 'dueDate', kind: 'date', optional: true },
      { key: 'completed', kind: 'boolean', optional: false },
    ] },
    { key: 'Meeting', name: '会议', fields: [
      { key: 'startTime', kind: 'instant', optional: false },
      { key: 'minutes', kind: 'string', optional: true },
    ] },
    { key: 'ProductDocument', name: '产品资料', fields: [
      { key: 'revision', kind: 'integer', optional: false },
      { key: 'summary', kind: 'string', optional: true },
    ] },
  ],
  links: [
    { key: 'hasTask', name: '包含任务', source: 'Project', target: 'Task' },
    { key: 'holds', name: '召开会议', source: 'Project', target: 'Meeting' },
    { key: 'assigns', name: '形成任务', source: 'Meeting', target: 'Task' },
    { key: 'delivers', name: '产出资料', source: 'Task', target: 'ProductDocument' },
  ],
};
