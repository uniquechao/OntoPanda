# OntoPanda GoWind Admin React 管理端

统一采用 GoWind Admin React、React 19、TypeScript、Vite、React Router、Zustand 和 Ant Design 6。先阅读[开发约定](AGENTS.md)与[集群发布流程](../../../deployments/dev/README.md)。

## 应用结构

| 范围 | 入口 |
| --- | --- |
| 初始化、主题、国际化 | [main.tsx](src/main.tsx) 和 [bootstrap.ts](src/bootstrap.ts) |
| 身份与访问控制 | [session.ts](src/stores/session.ts)、[AuthGuard](src/router/guards/AuthGuard.tsx) |
| 业务路由与权限 | [router](src/router/index.tsx) |
| 侧栏、页签、偏好和页面容器 | [MainLayout](src/layouts/MainLayout/index.tsx) |
| 本体模型、建模中心、实例中心和目录 | [业务页面](src/pages/ontology/) |
| 生成接口 | [模型客户端](generated/modeling/service/v1/index.ts) |

菜单和路由使用 GoWind 的前端路由模式，根据后端返回的身份和权限码计算可见范围。侧栏“系统管理”提供用户、组织、角色、菜单和权限查询。菜单目录展示后端记录，修改后端菜单数据不会自动添加新的业务路由。新页面需注册到受保护的路由树，配套服务端接口鉴权和浏览器用例。未授权用户不能通过直接输入路径取得受限业务数据。

## 开发与发布

在仓库根目录运行 `python3 scripts/cluster.py release` 发起增量同步。编译、测试、打包和浏览器验收在 K8s 执行，禁止工作区直接运行 pnpm。上游可选模块见[源码说明](../../upstream/gowind-1.11.0/README.md)。
