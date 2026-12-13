import { useState } from 'react';
import { Button, Card, Col, Flex, Row, Segmented, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';

const variants = [
  { id: 'horizontal-login', title: '登录页标志', use: '深绿背景 · 白字蓝耳', width: 320 },
  { id: 'horizontal', title: '标准横版', use: '侧栏与页眉', width: 280, themed: true },
  { id: 'symbol', title: '独立标志', use: '折叠侧栏与头像', width: 136, themed: true },
  { id: 'signature', title: '竖版组合', use: '文档与演示稿', width: 156, themed: true },
  { id: 'wordmark', title: '品牌字标', use: '启动页与署名', width: 240, themed: true, formats: ['svg'] },
  { id: 'loading', title: '加载动画', use: '2 秒循环 · 支持减少动态效果', width: 112, formats: ['svg'] },
  { id: 'favicon', title: '浏览器图标', use: '标签页与收藏夹', width: 48, formats: ['svg', 'png', 'ico'] },
  { id: 'touch', title: '桌面图标', use: '180 × 180 px', width: 114, opaque: true },
  { id: 'share', title: '分享封面', use: '1200 × 630 px', width: 280, opaque: true },
];
const colors = [['藏蓝', '#0A2B50'], ['亮蓝', '#207FE4'], ['薄荷绿', '#64EAB8'], ['纯白', '#FFFFFF']];
const base = '/assets/brand/';
const checks = 'repeating-conic-gradient(#eaf0f6 0 25%, #fff 0 50%) 0 0 / 20px 20px';

export default function BrandKit() {
  const [dark, setDark] = useState(false);
  return <Flex vertical gap={12} role="region" aria-label="品牌资源">
    <Card size="small">
      <Flex align="center" wrap justify="space-between" gap={12}>
        <Flex vertical gap={4}>
          <Typography.Text strong copyable>OntoPanda</Typography.Text>
          <Typography.Text copyable>多维知识关联与智能连接，知识汇聚。</Typography.Text>
        </Flex>
        <Flex wrap gap={16}>
          {colors.map(([label, value]) => <Flex key={value} align="center" gap={8}>
            <span style={{ width: 30, height: 30, borderRadius: 6, background: value, border: '1px solid #80808044' }} />
            <Flex vertical>
              <Typography.Text type="secondary">{label}</Typography.Text>
              <Typography.Text copyable>{value}</Typography.Text>
            </Flex>
          </Flex>)}
        </Flex>
      </Flex>
    </Card>
    <Flex wrap align="center" justify="space-between" gap={8}>
      <Flex align="center" gap={8} wrap>
        <Segmented value={dark ? 'night' : 'day'} onChange={value => setDark(value === 'night')}
          options={[{ label: '浅色背景', value: 'day' }, { label: '深色背景', value: 'night' }]} />
        <Typography.Text type="secondary">标准标志与字标随背景切换版本，棋盘格表示透明。</Typography.Text>
      </Flex>
      <Button type="primary" icon={<DownloadOutlined />} href={base + 'ontopanda.zip'} download="OntoPanda.zip">下载全部</Button>
    </Flex>
    <Row gutter={[12, 12]}>
      {variants.map(({ id, title, use, width, formats = ['svg', 'png'], themed, opaque }) => {
        const name = id + (dark && themed ? '-dark' : '');
        const src = base + name + '.svg';
        const background = id === 'horizontal-login' ? '#062d31' : dark ? '#10223a' : opaque ? '#eef3f8' : checks;
        return <Col key={id} xs={24} md={12} xl={8}>
          <Card size="small" style={{ height: '100%' }}>
            <Flex vertical gap={8}>
              <Flex align="center" justify="center" style={{ borderRadius: 6, height: 162, padding: 8, background }}>
                <img alt={title} src={src} style={{ width, maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              </Flex>
              <Flex justify="space-between" align="center" wrap gap={4}>
                <Typography.Text strong copyable={{ text: src, tooltips: ['复制 SVG 路径', '已复制'] }}>{title}</Typography.Text>
                <Flex>
                  {formats.map(ext => <Button key={ext} size="small" type="link" aria-label={title + ' ' + ext.toUpperCase()}
                    download={'OntoPanda-' + name + '.' + ext} href={base + name + '.' + ext}>{ext.toUpperCase()}</Button>)}
                </Flex>
              </Flex>
              <Typography.Text type="secondary">{use} · {opaque ? '有底色' : '透明底'}</Typography.Text>
            </Flex>
          </Card>
        </Col>;
      })}
    </Row>
  </Flex>;
}
