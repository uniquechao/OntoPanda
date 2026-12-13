# GoWind Admin 接入记录

[工程首页](../README.md) · [模块边界](frameworks.md) · [集群设计](platform.md)

## 源码基线

采用 [GoWind Admin 1.11.0](https://github.com/tx7do/go-wind-admin/releases/tag/1.11.0)，对应上游提交 [2547e5895b19ff43a09d7040eefcb659fe771755](https://github.com/tx7do/go-wind-admin/tree/2547e5895b19ff43a09d7040eefcb659fe771755)。保留上游 [MIT 许可证](../LICENSE)、Go 模块名、依赖锁文件和已生成的接口代码。当前以源码快照方式管理，无嵌套 Git 仓库。

| 功能 | 工程入口 |
| --- | --- |
| Go 管理服务 | [启动入口](../backend/app/admin/service/cmd/server/main.go) 和 [Ent 装配](../backend/app/admin/service/cmd/server/wiring_ent.go) |
| 用户、部门、职位与租户 | [身份契约](../backend/api/protos/identity/service/v1/) 和 [组织和人员管理](../frontend/admin/react/src/pages/system/Management.tsx) |
| 角色、权限、菜单、接口 | [权限契约](../backend/api/protos/permission/service/v1/) 和 [路由和访问控制](../frontend/admin/react/src/router/index.tsx) |
| React 登录与调用 | [启动配置](../frontend/admin/react/src/bootstrap.ts) 和 [生成的客户端](../frontend/admin/react/generated/) |
| 后端配置样例 | [配置目录](../backend/app/admin/service/configs/) |

上游的用户与角色标识是身份来源。新增工作区成员、项目授权和来源范围映射时复用这些标识。应用服务在权限点检查之后校验对象、关系和证据的业务范围。计划中的独立 Agent 调度器尚未接入。上游自带的 AI、脚本与工作流前端代码保留在[参考目录](../frontend/upstream/gowind-1.11.0/README.md)，尚未验证其隔离边界，在完成评估前不要向业务角色开放执行权限。

## 正式管理端

- 工作台功能已经注册为管理端路由。入口使用 `@go-wind/admin-react` 的路由工厂、身份与用户状态、权限判断、菜单转换、主题和偏好设置。复用上游 React 的侧栏、标签页、页签状态及登录守卫，主布局和顶部操作区按 OntoPanda 的功能范围装配。
- `/ontology/model` 展示当前 PLM 模型。平台管理员通过 `/ontology/studio` 和 `/ontology/instances` 维护模型与实例。系统目录由后端 API 提供，前端路由模式只挂载已接入的页面。未授权路由返回 403 提示，未登录转到登录页。令牌不随页面刷新恢复。
- [开发约定](../frontend/admin/react/AGENTS.md)要求所有后续模块走同一套管理端入口和整包检查。原 portal 构建目标已移除。原工作台和上游未集成模块的完整源码可在提交 `7ec9955` 查看。

## 本地调整

- 只引入后端和 React 前端。略过 Vue 模板、上游协作指令、部署脚本目录、Compose 样例和演示 SQL。移除相应 Make 目标，`make ts` 仅调用 React 的 Buf 模板。
- 上游 React 包已将 SSE 常量移入 `@go-wind/admin-react`。Go 侧核对本地事件契约，前端类型检查核对包导出。集群运行后端测试时应检出整个工程，保留相对路径。
- 管理端默认标题为“OntoPanda · 企业本体中台”，浏览器持久化命名空间为 `ontopanda`。后端移除了演示站点的跨域授权。
- 保留 Ent 和 PostgreSQL 路径，要求显式使用 Casbin。策略装载返回错误时终止启动。禁止服务使用内置登录信封开发密钥或缺少业务加密密钥启动。原有示例和兼容代码不代表可用于生产的安全配置。
- 后端镜像从挂载目录读取配置，构建时恢复 Go 依赖校验。JWT 与数据库等配置模板不包含上游演示凭证。

## Kubernetes 接入约定

正式后台使用[管理端发布流程](../deployments/dev/README.md)。以下为部署参考，具体以集群 Job 为准。工作区服务器只编辑源码。集群开发环境需提供 PostgreSQL、Redis 和 S3 兼容对象存储，按环境分配凭证。

1. 在构建任务中以 `backend/` 为上下文使用 [Dockerfile](../backend/Dockerfile)，Go 版本见 [go.mod](../backend/go.mod)。以 `frontend/admin/react/` 为上下文使用 [前端 Dockerfile](../frontend/admin/react/scripts/deploy/Dockerfile)，传入登录信封的 SPKI 公钥 `VITE_PASSWORD_RSA_PUB`。前端构建参数只能放公开信息。当前公钥在构建时注入，若各环境使用不同公钥，需要按环境构建前端或先实现运行时公钥配置。
2. 以配置样例为基础，在集群中完整挂载 `/app/configs`。通过 Secret 提供 PostgreSQL DSN、Redis 认证、Asynq URI 与对象存储凭证，配置实际服务域名。JWT 签名密钥对用 `GWA_AUTH_JWT_PRIVATE_KEY` 和 `GWA_AUTH_JWT_PUBLIC_KEY` 注入。另用 `GOWIND_PASSWORD_RSA_PRIVATE_KEY` 注入匹配前端的独立登录私钥，`GOWIND_CRYPTO_KEY` 用于业务加密。
3. 默认关闭 API 自动迁移。新库需要先完成受控建表和首个管理员、角色及 API 授权初始化，由专用迁移 Job 开启 ONTOPANDA_BOOTSTRAP 并注入首次管理员初始密码。禁止直接导入上游演示帐号。
4. 镜像入口为 `/app/bin/server -c /app/configs`。同域 Ingress 将 `/admin/` 转至后端 7788，`/events` 转至 SSE 7789 并关闭响应缓冲，其余转至前端 8080。应用使用 HTTPS。
5. 集群验收包括 Go 编译和测试、React 依赖锁定安装、类型检查和构建、数据库迁移、登录、新增部门和用户、角色授权与撤权、跨租户及同租户跨项目拒绝访问。新业务接口再按 [首个联调任务](frameworks.md) 验收。

升级时以记录的提交为基准比较上游差异，优先复核生成模板、授权装配、配置、密码信封、依赖锁及 SSE 事件名。保留本工程的说明文件、业务模型和所有本地修改。
