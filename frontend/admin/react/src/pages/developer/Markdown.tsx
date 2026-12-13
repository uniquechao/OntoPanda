import { createElement, useId, useState } from 'react';
import { App, Button, Card, Col, Flex, Input, Row, Segmented, Space, Tooltip, Typography } from 'antd';
import { LinkOutlined, BoldOutlined, CheckSquareOutlined, BorderOutlined, CodeOutlined, DownloadOutlined, ItalicOutlined, OrderedListOutlined, UnorderedListOutlined } from '@ant-design/icons';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import '@github/markdown-toolbar-element';
import './markdown.css';

const sample = [
  '## MTR-88 / B 供货复核', '',
  '工程样机已通过耐久测试，**量产条件仍需确认**。', '',
  '- [x] 核对电机版本', '- [ ] 复核新版供货资质', '- [ ] 补齐量产耐久报告', '',
  '| 事项 | 负责人 |', '| --- | --- |', '| 供货资质 | 采购 |', '| 转速校准 | 制造工艺 |',
].join('\n');

function Preview({ value }: { value: string }) {
  return <div className="md-preview" aria-label="Markdown 预览">
    {value ? <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img']}
      components={{
        a: ({ children }) => <span>{children}</span>,
        input: ({ checked }) => checked
          ? <CheckSquareOutlined aria-label="已完成" style={{ color: 'var(--ant-color-success)' }} />
          : <BorderOutlined aria-label="未完成" />,
      }}>
      {value}
    </ReactMarkdown> : <Typography.Text type="secondary">输入内容后可预览排版</Typography.Text>}
  </div>;
}

export default function Markdown() {
  const [value, write] = useState(sample);
  const [mode, setMode] = useState('note');
  const editor = useId();
  const { message, modal } = App.useApp();
  function download() {
    const href = URL.createObjectURL(new Blob([value], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = href;
    a.download = 'OntoPanda-note.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    void message.success('已生成 Markdown 文件');
  }
  const tools = [
    ['header', '标题', 'H'], ['bold', '加粗', <BoldOutlined />], ['italic','斜体', <ItalicOutlined />],
    ['quote', '引用', '❝'], ['code','代码',<CodeOutlined />], ['link','链接',<LinkOutlined />],
    ['unordered-list','项目符号',<UnorderedListOutlined />], ['ordered-list','有序列表',<OrderedListOutlined />],
    ['task-list','任务清单',<CheckSquareOutlined />],
  ] as const;
  function format(tag: string) {
    document.getElementById(editor + tag)?.click();
  }
  return <Card size="small">
    <Flex vertical gap={12}>
      <Flex wrap align="center" justify="space-between" gap={8}>
        <Segmented value={mode} onChange={setMode} options={[
          { value: 'note', label: '编写' }, { value: 'split', label: '分栏编辑' }, { value: 'preview', label: '预览' },
        ]} />
        <Space wrap>
          <Typography.Text copyable={{ text: value }}>复制源码</Typography.Text>
          <Button type="primary" icon={<DownloadOutlined />} disabled={!value} onClick={download}>下载 .md</Button>
        </Space>
      </Flex>
      {mode !== 'preview' && <Space wrap size={4}>
        {createElement('markdown-toolbar', {for: editor, hidden:true},
          ...tools.map(([tag]) => createElement('md-' + tag, {key:tag,id:editor + tag})))}
        {tools.map(([tag,label,icon]) => <Tooltip key={tag} title={label}>
          <Button type="text" aria-label={label} onMouseDown={e => e.preventDefault()} onClick={() => format(tag)}>{icon}</Button>
        </Tooltip>)}
        <Button type="link" onClick={() => modal.confirm({ title: '用演示文档替换当前内容？',
          okText: '恢复示例', cancelText: '取消', onOk: () => write(sample) })}>恢复示例</Button>
      </Space>}
      <Row gutter={[12,12]}>
        {mode !== 'preview' && <Col xs={24} lg={mode === 'split' ? 12 : 24}>
          <Input.TextArea aria-label="Markdown 源码" id={editor} onInput={e => write(e.currentTarget.value)} onKeyDown={e => {
            if (!(e.ctrlKey || e.metaKey) || !['b','i','k'].includes(e.key)) return;
            e.preventDefault();
            format(e.key === 'b' ? 'bold' : e.key === 'i' ? 'italic' : 'link');
          }} value={value} onChange={event => write(event.target.value)}
            rows={17} style={{ fontFamily: 'ui-monospace, monospace', lineHeight: 1.8 }} />
        </Col>}
        {mode !== 'note' && <Col xs={24} lg={mode === 'split' ? 12 : 24}><Preview value={value} /></Col>}
      </Row>
      <Typography.Text type="secondary">{value.length} 字符 · 三种视图共用草稿。仅保留在当前页面，请在离开前下载或复制。预览不加载外部图片。</Typography.Text>
    </Flex>
  </Card>;
}
