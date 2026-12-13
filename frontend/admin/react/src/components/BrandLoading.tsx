import { Flex, Spin } from 'antd';

export default function BrandLoading({ fullscreen = false }: { fullscreen?: boolean }) {
  const size = fullscreen ? 108 : 72;
  const spinner = <Spin fullscreen={fullscreen} delay={120} aria-label="正在加载"
    indicator={<img src="/assets/brand/loading.svg" alt="正在加载"
      style={{ width: size, height: size, position: 'static', margin: 0, animation: 'none' }} />} />;
  return fullscreen ? spinner : <Flex align="center" justify="center" style={{ minHeight: 160 }}>{spinner}</Flex>;
}
