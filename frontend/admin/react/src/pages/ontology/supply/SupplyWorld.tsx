import { useEffect, useRef, useState } from 'react';
import { Button, Flex } from 'antd';
import { DownOutlined } from '@ant-design/icons';
import BrandMark from '@/components/BrandMark';
import { paint } from './factory';
import './supply.css';

const stops = [
  { label: '电机供货', title: '新电机，能按时供货吗？', body: '从供应商 A 的库存追到电机版本。A 版资质已批，B 版仍在复核。' },
  { label: '质量核验', title: '样机通过，能量产吗？', body: '20 台 B 版样机已通过耐久测试。量产还缺一份独立的耐久签核。' },
  { label: '装配评审', title: '换版会影响哪些产品？', body: '沿 6 份在用物料清单找到 3 款风筒。转速校准工序待签，切换日尚未批准。' },
];

// Adapted from scroll-world's scrub-engine.js (MIT, see scroll-world.LICENSE).
// A single camera replaces video segments. The login form is outside the track.
export default function SupplyWorld() {
  const viewport = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, select] = useState(0);
  useEffect(() => {
    const host = viewport.current;
    const surface = canvas.current;
    const ctx = surface?.getContext('2d');
    if (!host || !surface || !ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const last = stops.length - 1;
    let position = 0;
    let frame = 0;
    function draw() {
      frame = 0;
      if (!host || !surface || !ctx) return;
      const distance = Math.max(1,host.scrollHeight - host.clientHeight);
      const progress = Math.min(last,Math.max(0,host.scrollTop / distance * last));
      const local = progress % 1;
      const smooth = local * local * (3 - 2 * local);
      const target = Math.floor(progress) + smooth;
      position = reduced.matches ? Math.round(progress) : position + (target - position) * .18;
      if (Math.abs(target - position) < .002) position = target;
      else if (!reduced.matches) frame = requestAnimationFrame(draw);
      surface.dataset.settled = String(!frame);
      select(Math.round(position));
      paint(ctx, position);
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    function resize() {
      if (!surface) return;
      const scale = Math.min(devicePixelRatio || 1,2);
      surface.width = Math.round(surface.clientWidth * scale);
      surface.height = Math.round(surface.clientHeight * scale);
      schedule();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(surface);
    resize();
    host.addEventListener('scroll', schedule, { passive: true });
    reduced.addEventListener('change',schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      host.removeEventListener('scroll',schedule);
      reduced.removeEventListener('change',schedule);
    };
  }, []);

  function visit(i: number) {
    const host = viewport.current;
    if (!host) return;
    host.scrollTo({ top: (host.scrollHeight - host.clientHeight) * i / (stops.length - 1),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  const stop = stops[index];
  return <aside ref={viewport} className="supply-world" aria-label="PLM 供货演练">
    <div className="supply-stage">
      <Flex align="center" justify="space-between">
        <div className="supply-brand"><BrandMark variant="horizontal-login" size={80} /></div>
        <span className="supply-caption">企业本体中台</span>
      </Flex>
      <div className="supply-story" aria-live="polite">
        <small>PLM 供货演练  /  MTR-88 · B</small>
        <h1>{stop.title}</h1><p>{stop.body}</p>
      </div>
      <canvas ref={canvas} role="img" aria-label={stop.label + '微缩场景'} />
      <Flex className="supply-nav" align="center" justify="space-between" gap={8}>
        {stops.map((item,i) => <Button type="text" key={item.label} aria-pressed={index === i} onClick={() => visit(i)}>
          <span>0{i + 1}</span>{item.label}
        </Button>)}
      </Flex>
      <div className="supply-hint"><DownOutlined /> 滚动探索供货流程</div>
    </div>
    <div className="supply-track" aria-hidden="true" />
  </aside>;
}
