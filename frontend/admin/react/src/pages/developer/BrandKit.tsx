import { useState } from 'react';
import { Button, Card, Col, Flex, Row, Segmented, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';

const variants = [
  { id: 'signature', title: '竖版组合', use: '文档与演示稿', width: 192 },
  { id: 'horizontal', title: '横版组合', use: '登录页与侧栏', width: 300 },
  { id: 'symbol', title: '独立标志', use: '折叠侧栏与头像', width: 164 },
  { id: 'favicon', title: '浏览器图标', use: '标签页与收藏夹', width: 48 },
  { id: 'touch', title: '桌面图标', use: '180 × 180 px', width: 124 },
  { id: 'share', title: '分享封面', use: '1200 × 630 px', width: 320 },
];
const colors = [['藏蓝', '#0A2B50'], ['亮蓝', '#207FE4'], ['薄荷绿', '#64EAB8']];
const base = '/assets/brand/';
const checks = 'repeating-conic-gradient(#eaf0f6 0 25%, #fff 0 50%) 0 0 / 20px 20px';

export default function BrandKit() {
  const [dark, setDark] = useState(false);
  return <Flex vertical gap={12}>
    <Flex wrap align="center" justify="space-between" gap={12}>
      <Flex align="center" gap={8} wrap>
        <Segmented value={dark ? 'night' : 'day'} onChange={value => setDark(value === 'night')}
          options={[{ label: '浅色背景', value: 'day' }, { label: '深色背景', value: 'night' }]} />
        <Typography.Text type="secondary">前三款随背景切换下载版本。棋盘格表示透明。</Typography.Text>
      </Flex>
      <Button type="primary" icon={<DownloadOutlined />} href={base + 'ontopanda.zip'} download="OntoPanda.zip">下载全部</Button>
    </Flex>
    <Row gutter={[12, 12]}>
      {variants.map(({ id, title, use, width }) => {
        const fixed = id === 'touch' || id === 'share';
        const name = id + (dark && !fixed && id !== 'favicon' ? '-dark' : '');
        const formats = id === 'favicon' ? ['svg', 'png', 'ico'] : ['svg', 'png'];
        return <Col key={id} xs={24} md={12} xl={8}>
          <Card size="small">
            <Flex vertical gap={8}>
              <Flex align="center" justify="center" style={{
                borderRadius: 6, height: 202, padding: 8,
                background: dark ? '#10223a' : fixed ? '#eef3f8' : checks,
              }}>
                <img alt={title} src={base + name + '.svg'}
                  style={{ width, maxWidth: '94%', maxHeight: '100%', objectFit: 'contain' }} />
              </Flex>
              <Flex justify="space-between" align="center" wrap gap={4}>
                <Flex vertical>
                  <Typography.Text strong>{title}</Typography.Text>
                  <Typography.Text type="secondary">{use} · {fixed ? '有底色' : '透明底'}</Typography.Text>
                </Flex>
                <Flex>
                  {formats.map(ext => <Button key={ext} size="small" type="link" aria-label={title + ' ' + ext.toUpperCase()}
                    download={'OntoPanda-' + name + '.' + ext} href={base + name + '.' + ext}>{ext.toUpperCase()}</Button>)}
                </Flex>
              </Flex>
            </Flex>
          </Card>
        </Col>;
      })}
    </Row>
    <Card size="small">
      <Flex wrap align="center" justify="space-between" gap={12}>
        <Flex align="center" gap={12}>
          <img width={72} height={72} alt="加载动画" src={base + 'loading.svg'} />
          <Flex vertical>
            <Typography.Text strong>加载动画</Typography.Text>
            <Typography.Text type="secondary">透明底 · 2 秒循环 · 跟随系统减少动态效果</Typography.Text>
          </Flex>
        </Flex>
        <Button icon={<DownloadOutlined />} href={base + 'loading.svg'} download="OntoPanda-loading.svg">下载动画 SVG</Button>
      </Flex>
    </Card>
    <Card size="small"><Flex align="center" wrap gap={20}>
      <Typography.Text strong>品牌色</Typography.Text>
      {colors.map(([label, value]) => <Flex key={value} align="center" gap={8}>
        <span style={{ width: 20, height: 20, borderRadius: 5, background: value, border: '1px solid #80808044' }} />
        <Typography.Text>{label}</Typography.Text>
        <Typography.Text copyable>{value}</Typography.Text>
      </Flex>)}
    </Flex></Card>
  </Flex>;
}
