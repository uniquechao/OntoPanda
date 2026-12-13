import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import Workbench from './Workbench';
import './style.css';

const root = document.getElementById('root');
if (root) createRoot(root).render(
  <ConfigProvider locale={zhCN} theme={{ token: {
    colorPrimary: '#0a7065', colorText: '#173331', borderRadius: 8,
    fontFamily: '"Inter","PingFang SC","Microsoft YaHei",sans-serif',
  } }}>
    <Workbench />
  </ConfigProvider>,
);
