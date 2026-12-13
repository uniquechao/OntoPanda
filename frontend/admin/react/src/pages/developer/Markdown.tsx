import { useRef, useState, type ComponentRef } from 'react';
import { App, Button, Card, Col, Flex, Input, Row, Segmented, Space, Tooltip, Typography } from 'antd';
import { BoldOutlined, CheckSquareOutlined, BorderOutlined, CodeOutlined, DownloadOutlined, ItalicOutlined, OrderedListOutlined, UnorderedListOutlined } from '@ant-design/icons';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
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
  const [mode, setMode] = useState('split');
  const input = useRef<ComponentRef<typeof Input.TextArea>>(null);
  const { message, modal } = App.useApp();
  function insert(left: string, right = '', text = '文字') {
    const area = input.current?.resizableTextArea?.textArea;
    if (!area) return;
    const { selectionStart: start, selectionEnd: end } = area;
    const selection = value.slice(start,end) || text;
    const before = value.slice(0,start);
    const prefix = !right && before && !before.endsWith('\n') ? '\n' + left : left;
    write(before + prefix + selection + right + value.slice(end));
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(start + prefix.length, start + prefix.length + selection.length);
    });
  }
  function download() {
    const href = URL.createObjectURL(new Blob([value], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = href;
    a.download = 'OntoPanda-note.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    void message.success('已生成 Markdown 文件');
  }
  const tools: { label: string; icon: React.ReactNode; args: Parameters<typeof insert> }[] = [
    { label: '二级标题', icon: 'H2', args: ['## ', '', '标题'] },
    { label: '加粗', icon: <BoldOutlined />, args: ['**','**'] },
    { label: '斜体', icon: <ItalicOutlined />, args: ['*','*'] },
    { label: '行内代码', icon: <CodeOutlined />, args: ['`','`','MTR-88'] },
    { label: '项目符号', icon: <UnorderedListOutlined />, args: ['- '] },
    { label: '有序列表', icon: <OrderedListOutlined />, args: ['1. '] },
    { label: '任务清单', icon: <CheckSquareOutlined />, args: ['- [ ] ', '', '待办事项'] },
  ];
  return <Card size="small">
    <Flex vertical gap={12}>
      <Flex wrap align="center" justify="space-between" gap={8}>
        <Segmented value={mode} onChange={setMode} options={[
          { value: 'note', label: '轻量备注' }, { value: 'split', label: '分栏编辑' }, { value: 'preview', label: '阅读预览' },
        ]} />
        <Space wrap>
          <Typography.Text copyable={{ text: value }}>复制源码</Typography.Text>
          <Button type="primary" icon={<DownloadOutlined />} disabled={!value} onClick={download}>下载 .md</Button>
        </Space>
      </Flex>
      {mode !== 'preview' && <Space wrap size={4}>
        {tools.map(item => <Tooltip key={item.label} title={item.label}>
          <Button type="text" aria-label={item.label} onMouseDown={e => e.preventDefault()} onClick={() => insert(...item.args)}>{item.icon}</Button>
        </Tooltip>)}
        <Button type="link" onClick={() => modal.confirm({ title: '用演示文档替换当前内容？',
          okText: '恢复示例', cancelText: '取消', onOk: () => write(sample) })}>恢复示例</Button>
      </Space>}
      <Row gutter={[12,12]}>
        {mode !== 'preview' && <Col xs={24} lg={mode === 'split' ? 12 : 24}>
          <Input.TextArea aria-label="Markdown 源码" ref={input} value={value} onChange={event => write(event.target.value)}
            rows={mode === 'note' ? 6 : 17} style={{ fontFamily: 'ui-monospace, monospace', lineHeight: 1.8 }} />
        </Col>}
        {mode !== 'note' && <Col xs={24} lg={mode === 'split' ? 12 : 24}><Preview value={value} /></Col>}
      </Row>
      <Typography.Text type="secondary">{value.length} 字符 · 三种视图共用草稿。仅保留在当前页面，请在离开前下载或复制。预览不加载外部图片。</Typography.Text>
    </Flex>
  </Card>;
}
