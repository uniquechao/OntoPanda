import BrandLoading from '@/components/BrandLoading';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, RouterProvider, useBlocker, useNavigate, useOutletContext } from 'react-router-dom';
import { Modal, Result } from 'antd';
import {
  AccessibleRoutesContext, createAccessibleRouter, useAuthStore, useUserStore, useAccess,
} from '@go-wind/admin-react';
import type { AppRouteObject } from '@go-wind/admin-react';
import { AuthGuard } from './guards';
import MainLayout from '@/layouts/MainLayout';
import { homeTab, useTabsStore } from '@/stores/tabs';
import Dashboard from '@/pages/ontology/Dashboard';
import Templates from '@/pages/developer/Templates';
import Components from '@/pages/developer/Components';
import BrandKit from '@/pages/developer/BrandKit';
import Icons from '@/pages/developer/Icons';
import Login from '@/pages/ontology/Login';
import type { Item } from '@/pages/system/Fields';
import Audit from '@/pages/system/Audit';
import Management from '@/pages/system/Management';
import Directory from '@/pages/ontology/Directory';
import Instances from '@/pages/ontology/Instances';
import Modeling from '@/pages/ontology/Modeling';
import { request } from '@/pages/ontology/api';
import { expireSession } from '@/stores/session';

const Markdown = lazy(() => import('@/pages/developer/Markdown'));

function BusinessPage({ page }: { page: string }) {
  const token = useAuthStore(state => state.accessToken) ?? '';
  const navigate = useNavigate();
  const { dirty, setDirty } = useOutletContext<{ dirty: boolean; setDirty: (value: boolean) => void }>();
  const blocker = useBlocker(dirty);
  if (page === 'templates') return <Templates />;
  if (page === 'components') return <Components />;
  if (page === 'markdown') return <Suspense fallback={<BrandLoading />}><Markdown /></Suspense>;
  if (page === 'brand') return <BrandKit />;
  if (page === 'icons') return <Icons />;
  if (page === 'studio') return <>
    <Modeling token={token} dirty={dirty} setDirty={setDirty} />
    <Modal open={blocker.state === 'blocked'} title="丢弃未保存的修改？" okText="丢弃修改" cancelText="继续编辑"
      onCancel={() => blocker.reset?.()} onOk={() => {
        setDirty(false);
        blocker.proceed?.();
      }} />
  </>;
  if (page === 'instances') return <Instances token={token} studio={() => navigate('/ontology/studio')} />;
  if (page === 'audit') return <Audit token={token} />;
  if (page !== 'model') return <Management resource={page} token={token} />;
  return <Directory token={token} />;
}

function Logout() {
  const token = useAuthStore(s => s.accessToken);
  useEffect(() => {
    if (token) {
      const result = request('logout', token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      expireSession(token);
      void result.catch(() => undefined);
    }
  }, [token]);
  return token ? <BrandLoading fullscreen /> : <Navigate to="/auth/login" replace />;
}

type Bundle = Awaited<ReturnType<typeof createAccessibleRouter>>;
function entry([path, name, title, icon]: [string, string, string, string], allowed: boolean): AppRouteObject {
  return {
    path, name, meta: { title, icon, hideInMenu: !allowed, hideInTab: !allowed },
    element: allowed ? <BusinessPage key={name} page={name} /> : <Result status="403" title="没有访问权限" />,
  };
}

export function AppRouter() {
  const token = useAuthStore(s => s.accessToken);
  const authenticated = !!token;
  const [menu,setMenu] = useState<Item[]>([]);
  useEffect(() => {
    if (!token) return;
    let current = true;
    async function load() {
      const cfg = await request<{items?:Item[];actions?:string[]}>('directory?resource=access',token ?? '');
      if (!current) return;
      const items=cfg.items ?? [];
      setMenu(prev => JSON.stringify(prev)===JSON.stringify(items)?prev:items);
      const state = useUserStore.getState();
      const codes = [...state.accessCodes.filter(code => !code.startsWith('directory:')), ...(cfg.actions ?? []).map(x=>'directory:'+x)];
      if (JSON.stringify(codes)!==JSON.stringify(state.accessCodes)) state.setAccessCodes(codes);
      const tabs = useTabsStore.getState().tabs;
      const visible = tabs.filter(t=>!items.some(x=>x.status==='OFF' && x.path===t.path)
        && (!t.path.startsWith('/system/') || codes.includes('directory:'+t.path.split('/')[2]) || t.path==='/system/audit'&&codes.includes('directory:roles')));
      if (visible.length!==tabs.length) useTabsStore.setState({tabs:visible});
    }
    const update = () => { void load().catch(() => undefined); };
    update();
    window.addEventListener('directory-navigation',update);
    window.addEventListener('focus',update);
    return () => {
      current = false;
      window.removeEventListener('directory-navigation',update);
      window.removeEventListener('focus',update);
    };
  },[token]);
  const tenant = useUserStore(s => s.userInfo?.tenantId);
  const { hasAccessByRoles, hasAccessByCodes } = useAccess();
  const platform = authenticated && tenant === '0' && hasAccessByRoles(['platform:admin']) && hasAccessByCodes(['sys:platform_admin']);
  const directory = authenticated && hasAccessByCodes(['directory:users']);
  const manager = directory && hasAccessByCodes(['directory:roles']);
  const [bundle, apply] = useState<Bundle>();
  const [error, fail] = useState(false);

  useEffect(() => {
    const configured = (route:AppRouteObject) => menu.find(x => x.kind === 'MENU' && x.path === route.path);
    function applyNavigation(routes:AppRouteObject[]) {
      for (const route of routes) {
        if (route.children) applyNavigation(route.children);
        const mark = configured(route);
        if (!mark || !route.meta || route.meta.hideInMenu) continue;
        if (mark.status === 'OFF') {
          route.meta.hideInMenu = true;
          route.meta.hideInTab = true;
          route.element = <Result status="403" title="页面已停用" />;
        } else {
          route.meta.title = mark.name ?? route.meta.title;
          route.meta.icon = mark.icon || route.meta.icon;
          route.meta.hideInMenu = !!mark.hidden;
        }
      }
      routes.sort((a,b) => (configured(a)?.rank ?? 0) - (configured(b)?.rank ?? 0));
    }
    const routes: AppRouteObject[] = [
      { path: '/auth/login', meta: { hideInMenu: true }, element: authenticated ? <Navigate to="/" replace /> : <Login /> },
      { path: '/auth/logout', meta: { hideInMenu: true }, element: <Logout /> },
      { path: '/', name: 'root', element: <AuthGuard><MainLayout /></AuthGuard>, children: [
        { index: true, meta: { hideInMenu: true, hideInTab: true }, element: <Navigate to={homeTab.path} replace /> },
        { path: homeTab.path, name: 'home', meta: { title: homeTab.title, icon: homeTab.icon },
          element: <Dashboard platform={platform} /> },
        entry(['/ontology/model', 'model', '本体模型', 'lucide:boxes'], authenticated),
        entry(['/ontology/studio', 'studio', '建模中心', 'lucide:workflow'], platform),
        entry(['/ontology/instances', 'instances', '实例中心', 'lucide:network'], platform),
        { name: 'system', path: '/system', meta: { title: '系统管理', icon: 'lucide:settings', hideInMenu: !directory }, children: [
          { index: true, meta: { hideInMenu: true, hideInTab: true }, element: <Navigate to="/system/users" replace /> },
          entry(['/system/users', 'users', '用户', 'lucide:users'], directory),
          entry(['/system/org-units', 'org-units', '组织', 'lucide:building-2'], manager),
          entry(['/system/roles', 'roles', '角色', 'lucide:shield'], manager),
          entry(['/system/menus', 'menus', '菜单', 'lucide:list-tree'], platform),
          entry(['/system/audit', 'audit', '审计中心', 'lucide:history'], manager),
          entry(['/system/permissions', 'permissions', '权限', 'lucide:key-round'], platform),
        ] },
        { name: 'developer', path: '/developer', meta: { title: '开发者', icon: 'lucide:code-xml', hideInMenu: !platform }, children: [
          { index: true, meta: { hideInMenu: true, hideInTab: true }, element: <Navigate to="/developer/templates" replace /> },
          entry(['/developer/templates', 'templates', '页面模板', 'lucide:panels-top-left'], platform),
          entry(['/developer/components', 'components', '组件规范', 'lucide:component'], platform),
          entry(['/developer/markdown', 'markdown', 'Markdown 编辑器', 'lucide:file-pen-line'], platform),
          entry(['/developer/brand', 'brand', '品牌设计', 'lucide:palette'], platform),
          entry(['/developer/icons', 'icons', '图标库', 'lucide:shapes'], platform),
        ] },
        { path: '*', meta: { hideInMenu: true, hideInTab: true }, element: <Result status="404" title="页面不存在" /> },
      ] },
    ];
    applyNavigation(routes);
    let active = true;
    let mounted: Bundle | undefined;
    createAccessibleRouter('frontend', { routes, defaultHomePath: homeTab.path }).then(next => {
      if (!active) return next.router.dispose();
      mounted = next;
      apply(next);
    }).catch(() => {
      if (active) fail(true);
    });
    return () => {
      active = false;
      mounted?.router.dispose();
    };
  }, [authenticated, directory, manager, platform, menu]);

  if (error) return <Result status="error" title="路由初始化失败" />;
  if (!bundle) return <BrandLoading fullscreen />;
  return <AccessibleRoutesContext.Provider value={bundle.routes}>
    <RouterProvider router={bundle.router} />
  </AccessibleRoutesContext.Provider>;
}
