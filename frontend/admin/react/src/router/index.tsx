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
import { homeTab } from '@/stores/tabs';
import Dashboard from '@/pages/ontology/Dashboard';
import Templates from '@/pages/developer/Templates';
import Components from '@/pages/developer/Components';
import BrandKit from '@/pages/developer/BrandKit';
import Icons from '@/pages/developer/Icons';
import Login from '@/pages/ontology/Login';
import Directory from '@/pages/ontology/Directory';
import Instances from '@/pages/ontology/Instances';
import Modeling from '@/pages/ontology/Modeling';
import { request } from '@/pages/ontology/api';
import { expireSession } from '@/stores/session';

const Markdown = lazy(() => import('@/pages/developer/Markdown'));

function BusinessPage({ page, title }: { page: string; title: string }) {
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
  return <Directory page={page} title={title} token={token} />;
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
    element: allowed ? <BusinessPage key={name} page={name} title={title} /> : <Result status="403" title="没有访问权限" />,
  };
}

export function AppRouter() {
  const authenticated = useAuthStore(s => !!s.accessToken);
  const tenant = useUserStore(s => s.userInfo?.tenantId);
  const { hasAccessByRoles, hasAccessByCodes } = useAccess();
  const platform = authenticated && tenant === '0' && hasAccessByRoles(['platform:admin']) && hasAccessByCodes(['sys:platform_admin']);
  const directory = platform || hasAccessByRoles(['tenant:manager']);
  const [bundle, apply] = useState<Bundle>();
  const [error, fail] = useState(false);

  useEffect(() => {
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
          entry(['/system/org-units', 'org-units', '组织', 'lucide:building-2'], directory),
          entry(['/system/roles', 'roles', '角色', 'lucide:shield'], directory),
          entry(['/system/menus', 'menus', '菜单', 'lucide:list-tree'], platform),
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
  }, [authenticated, directory, platform]);

  if (error) return <Result status="error" title="路由初始化失败" />;
  if (!bundle) return <BrandLoading fullscreen />;
  return <AccessibleRoutesContext.Provider value={bundle.routes}>
    <RouterProvider router={bundle.router} />
  </AccessibleRoutesContext.Provider>;
}
