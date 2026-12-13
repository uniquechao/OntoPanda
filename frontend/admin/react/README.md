# OntoPanda GoWind Admin React 管理端

统一采用 GoWind Admin React、React 19、TypeScript、Vite、React Router、Zustand 和 Ant Design 6。先阅读[开发约定](AGENTS.md)与[集群发布流程](../../../deployments/dev/README.md)。

## 应用结构

| 范围 | 入口 |
| --- | --- |
| 初始化、主题、国际化 | [main.tsx](src/main.tsx) 和 [bootstrap.ts](src/bootstrap.ts) |
| 身份与访问控制 | [session.ts](src/stores/session.ts)、[AuthGuard](src/router/guards/AuthGuard.tsx) |
| 业务路由与权限 | [router](src/router/index.tsx) |
| 侧栏、页签、偏好和页面容器 | [MainLayout](src/layouts/MainLayout/index.tsx) |
| 登录后首页与关系分布 | [首页看板](src/pages/ontology/Dashboard.tsx) |
| 开发者菜单（平台管理员） | [页面模板、组件规范、品牌设计与图标库](src/pages/developer/) |
| 共享列表与品牌 | [ListPanel](src/components/ListPanel.tsx)、[BrandMark](src/components/BrandMark.tsx)、[SVG](public/assets/ontopanda.svg) |
| 本体模型、建模中心、实例中心和目录 | [业务页面](src/pages/ontology/) |
| 生成接口 | [模型客户端](generated/modeling/service/v1/index.ts) |

菜单和路由使用 GoWind 的前端路由模式，根据后端返回的身份和权限码计算可见范围。侧栏“系统管理”提供用户、组织、角色、菜单和权限查询。菜单目录展示后端记录，修改后端菜单数据不会自动添加新的业务路由。新页面需注册到受保护的路由树，配套服务端接口鉴权和浏览器用例。未授权用户不能通过直接输入路径取得受限业务数据。

## 首页数据口径

首页与本体模型使用同一份 PLM 模型。首次发布前为内置示例，不统计实例。发布后平台管理员可以查看该版本的实例数。四项统计分别是对象类型数、对象字段总数、关系类型数和路径定义数。对象关系分布按参与的关系类型数量排序，自关联计算一次。选择对象后可查看关系方向。

## 开发与发布

在仓库根目录运行 `python3 scripts/cluster.py release` 发起增量同步。编译、测试、打包和浏览器验收在 K8s 执行，禁止工作区直接运行 pnpm。上游可选模块见[源码说明](../../upstream/gowind-1.11.0/README.md)。

## 登录页与供货演练

[登录页](src/pages/ontology/Login.tsx)的左侧演练改编自 [ECN-101](../../../docs/plm/ECN-101.md)。从电机供货、样机与量产证据到风筒装配，三站只读合成资料，不访问企业接口。桌面可滚动或点击导航，手机展示仓库缩略场景。开启减少动态效果时直接切换。右侧始终可登录，不要求看完演练。

[场景实现](src/pages/ontology/supply/)参考 [scroll-world](https://github.com/oso95/scroll-world) 的连续镜头、进度缓动与分段导航，保留 [MIT 许可](src/pages/ontology/supply/scroll-world.LICENSE)。相机在三维坐标系内移动，Canvas 绘制正交投影。未调用第三方视频服务。场景没有运行时媒体下载。品牌图形以熊猫、蓝色链扣和薄荷绿汇聚节点为主体。登录页使用 `horizontal-login` 透明横版，白色耳缘和亮蓝耳心在深绿背景上保持清晰。桌面宽度上限 320 px，手机宽度为 56vw、上限 268 px。侧栏跟随主题切换，收起时使用独立标志。浏览器使用简化小图标，链接分享与桌面图标使用有底色的专版。

### 品牌资源与加载动画

在「开发者 → 品牌设计」切换背景预览，单独下载 SVG、PNG 或取用 [ZIP 包](https://onto.panda.chaoa.xyz/assets/brand/ontopanda.zip)。深色背景版本带白色轮廓及白字。透明处包括熊猫外部与链扣内部，保留白色脸部和眼睛高光。棋盘格仅用于预览。

- [标志母版](public/assets/ontopanda.svg) 中的 `panda` 和 `links` 是[加载动画](scripts/loading.svg)的两个图层。动画周期 2 秒，系统减少动态效果时保持静止。启动时直接显示，React 页面使用 [BrandLoading](src/components/BrandLoading.tsx)，短于 120 毫秒的页面等待不显示动画。
- [资源生成器](scripts/brand.cjs) 在集群 Web Job 的 `scripts/check-web.sh` 中运行，从只读挂载的 Noto Sans CJK Medium 简体中文字库生成标语轮廓，使用 fontkit 2.0.4、resvg-js 2.6.2 和 fflate 0.8.2 生成 `public/assets/brand/`、`favicon.ico` 和 `logo.png`，随后进入 Vite 构建。修改图形后按[集群开发流程](../../../docs/development.md)重新生成并验收。运行网站无需额外字体或插件。

## 开发者示例

平台管理员从「开发者」打开以下页面。交互示例只保留在组件内存中，切换页面会清除数据，不调用业务写接口。

| 入口 | 用法 |
| --- | --- |
| [页面模板](src/pages/developer/Templates.tsx) | 列表、左树右表、主从详情、分步表单及布局规范。前三项共用 [供货清单](src/pages/developer/SupplyList.tsx)，可查询、按日期筛选、翻页、修改和批量删除。勾选跨页保留，改变筛选后清空 |
| [组件规范](src/pages/developer/Components.tsx) | 表单与按钮、选择与标签、日期与输入、工具栏分页及抽屉、反馈与状态。搜索物料编码后看摘要，增删部门和标签观察同步结果 |
| [Markdown 编辑器](src/pages/developer/Markdown.tsx) | 短备注用轻量模式，会议纪要、供货复核等长文用分栏模式。用工具栏给选区加格式，预览支持表格和任务清单。忽略 HTML 和外部图片，不打开外链。离开前复制源码或下载 UTF-8 文件 |
| [品牌设计](src/pages/developer/BrandKit.tsx) | 复制品牌名、标语、色值和 SVG 路径，预览与下载登录页专版、标准标志、字标、加载动画、图标与封面 |
| [图标库](src/pages/developer/Icons.tsx) | 检索菜单与按钮图标并复制名称 |

演示用例包括不选物料直接批量删除时的警告、重复物料编码的校验、提交成功反馈、取消或确认删除、无匹配结果、加载失败和重试。模板页的日期范围包含首尾两天。
