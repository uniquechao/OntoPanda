import { useContext, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useMatches, useNavigate } from 'react-router-dom';
import { App, Avatar, Breadcrumb, Button, ConfigProvider, Drawer, Flex, Grid, Layout, Space, Tooltip, Typography } from 'antd';
import { LogoutOutlined, MenuFoldOutlined, MenuUnfoldOutlined, MoonOutlined, ReloadOutlined, SettingOutlined, SunOutlined } from '@ant-design/icons';
import { PageContainer } from '@ant-design/pro-components';
import {
  AccessibleRoutesContext, PreferencesPanel, useAccess, usePreferencesStore, useThemeConfig, useUserStore,
} from '@go-wind/admin-react';
import SiderMenu from './components/SiderMenu';
import TabsBar from './components/TabsBar';
import AppFooter from './components/Footer';
import { useMenuData } from './hooks/useMenuData';
import { useLayoutState } from './hooks/useLayoutState';
import { usePageRefreshStore } from '@/stores/pageRefresh';

export default function MainLayout() {
  const routes = useContext(AccessibleRoutesContext);
  const { userRoles, accessCodes } = useAccess();
  const permissions = useMemo(() => [...userRoles, ...accessCodes], [userRoles, accessCodes]);
  const menu = useMenuData({ dynamicRoutes: routes ?? undefined, permissions }) ?? [];
  const { openKeys, setOpenKeys } = useLayoutState();
  const { preferences, setPreferences } = usePreferencesStore();
  const profile = useUserStore(s => s.userInfo);
  const { refreshTrigger, triggerRefresh } = usePageRefreshStore();
  const theme = useThemeConfig();
  const [settings, showSettings] = useState(false);
  const [drawer, showDrawer] = useState(false);
  const [dirty, setDirty] = useState(false);
  const { modal } = App.useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const matches = useMatches();
  const crumbs = matches.flatMap(m => {
    const handle = m.handle as { title?: string } | undefined;
    return handle?.title ? [{ title: handle.title }] : [];
  });
  const title = crumbs.at(-1)?.title ?? '工作台';
  useEffect(() => {
    document.title = title + ' · OntoPanda';
    return () => {
      document.title = 'OntoPanda · 企业本体中台';
    };
  }, [title]);
  const mobile = Grid.useBreakpoint().md === false;
  const dark = preferences.theme.mode === 'dark' ||
    (preferences.theme.mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const { sidebar } = preferences;
  const collapsed = sidebar.collapsed || sidebar.hidden || !sidebar.enable;
  const navigation = <SiderMenu menuData={menu} isMobile={mobile} isDark={dark}
    openKeys={openKeys} selectedKeys={[location.pathname]} onOpenChange={setOpenKeys} onNavigate={() => showDrawer(false)} />;
  function refresh() {
    if (!dirty) return triggerRefresh();
    modal.confirm({ title: '丢弃未保存的修改？', okText: '丢弃修改', cancelText: '继续编辑', onOk: () => {
      setDirty(false);
      triggerRefresh();
    } });
  }
  function toggleMenu() {
    if (mobile) return showDrawer(true);
    setPreferences({ sidebar: { enable: true, expandOnHover: false, hidden: false, collapsed: !collapsed } });
  }
  return <ConfigProvider theme={theme}>
    <Layout hasSider style={{ height: '100dvh', flexDirection: 'row' }}>
      {mobile ? <Drawer title="OntoPanda" placement="left" open={drawer} onClose={() => showDrawer(false)}
        size={280} styles={{ body: { padding: 0 } }}>{navigation}</Drawer> : navigation}
      <Layout style={{ minWidth: 0, marginLeft: !mobile && sidebar.expandOnHover && sidebar.enable && !sidebar.hidden ? 48 : 0 }}>
        <Layout.Header style={{ padding: '0 16px', height: 56, lineHeight: 'normal', background: 'var(--ant-color-bg-container)', borderBottom: '1px solid var(--ant-color-border-secondary)' }}>
          <Flex align="center" justify="space-between" style={{ height: '100%' }}>
            <Space>
              <Button type="text" aria-label={mobile ? '打开导航' : collapsed ? '展开侧栏' : '折叠侧栏'}
                icon={collapsed || mobile ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={toggleMenu} />
              {!mobile && <Breadcrumb items={[{ title: 'OntoPanda' }, ...crumbs]} />}
            </Space>
            <Space size={6}>
              <Tooltip title="刷新页面"><Button type="text" aria-label="刷新页面" icon={<ReloadOutlined />} onClick={refresh} /></Tooltip>
              <Button type="text" aria-label={dark ? '浅色主题' : '深色主题'} icon={dark ? <SunOutlined /> : <MoonOutlined />}
                onClick={() => setPreferences({ theme: { mode: dark ? 'light' : 'dark' } })} />
              <Button type="text" aria-label="偏好设置" icon={<SettingOutlined />} onClick={() => showSettings(true)} />
              {!mobile && <><Avatar size="small">{profile?.username?.slice(0, 1).toUpperCase()}</Avatar>
                <Typography.Text>{profile?.realname || profile?.username}</Typography.Text></>}
              <Button type="text" icon={<LogoutOutlined />} onClick={() => navigate('/auth/logout')}>退出</Button>
            </Space>
          </Flex>
        </Layout.Header>
        <TabsBar refresh={refresh} />
        <Layout.Content style={{ overflow: 'auto', padding: mobile ? 12 : 24 }} key={location.pathname + ':' + refreshTrigger}>
          <PageContainer title={title} breadcrumbRender={false} ghost>
            <Outlet context={{ dirty, setDirty }} />
          </PageContainer>
        </Layout.Content>
        {preferences.footer.enable && <AppFooter />}
      </Layout>
    </Layout>
    <PreferencesPanel open={settings} onClose={() => showSettings(false)} />
  </ConfigProvider>;
}
