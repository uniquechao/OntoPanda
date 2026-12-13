# GoWind Admin React 前端开发约定

执行 [K8s 开发测试流程](../../../docs/development.md)。每轮先增量同步，再在 K8s 主机发起集群任务。依赖、Lint、类型检查、打包、部署和浏览器验收均在集群内完成。

## 正式应用入口

唯一发布入口为 `frontend/admin/react/index.html` 和 `src/main.tsx`。使用 GoWind Admin React（`@go-wind/admin-react`）、React 19、TypeScript、Vite、React Router、Zustand 和 Ant Design 6。业务页面可以按需使用 ProComponents。

- 复用 GoWind 的 ThemeProvider、偏好设置、身份状态、AuthGuard、MainLayout、SiderMenu、TabsBar 和页面容器。新业务页面放入 `src/pages`，注册路由、标题、图标与授权条件。禁止给业务模块再建独立登录、横向导航或应用入口。
- 菜单和可访问路由必须来自同一份授权结果。已登录但无权访问时显示 403，未登录进入登录页。服务端独立校验 API 权限。令牌只驻留内存，退出时清理账户相关状态。
- 改造必须保留建模草稿的离开保护、版本管理与实例关联流程。新增模块按最小权限接入，禁止直接暴露上游演示、脚本和未验证的 Agent 能力。
- 全量执行 `pnpm lint`、`pnpm typecheck`、`pnpm run build` 和集群 Chromium 验收。测试侧栏、路由直达、页签、主题、登录退出、权限和业务写入。旧工作台构建记录不能作为正式后台的发布凭据。

## 组件规范

所有新增、改造的页面与共享组件必须使用 **Ant Design 6（`antd@6`）**。沿用项目锁定版本，升级依赖时保持 6.x。

- 表单、按钮、输入、选择、日期、表格、树、菜单、导航、弹窗、抽屉、确认、提示和加载状态均使用对应的 Ant Design 6 组件。允许复用底层为 Ant Design 6 的 GoWind、ProComponents 和项目业务封装。
- 禁止引入第二套基础 UI 库，禁止用原生控件、可点击的容器或手写 CSS 仿制同类控件。语义化结构、正文和排版可使用标准 HTML。
- 本体画布、图表和富文本的专用库仅负责专业内容渲染与编辑。外围工具栏、筛选、属性表单、操作按钮和对话框仍使用 Ant Design 6。
- 主题沿用应用的 ConfigProvider 和 Design Token。使用组件属性表达尺寸、状态和危险操作。图标按钮要有可访问名称。
- 提交前在 Kubernetes 开发或测试环境运行 `pnpm lint` 和 `pnpm typecheck`。评审时逐项核对交互控件的实现，ESLint 只能拦截部分违规写法。
