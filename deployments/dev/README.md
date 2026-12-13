# OntoPanda 工作台发布

当前开发集群使用单节点 Kubernetes。公网域名指向 `onto-entry` 的固定 ClusterIP。候选服务各自使用独立的 Deployment 和 ClusterIP。切换只更新主 Service 的 selector。

## 可发布的范围

工作台入口位于 `frontend/admin/react/portal`。它使用 React 19、Ant Design 6、GoWind 登录信封、用户身份和 Casbin 策略。PLM 内置示例取自 `backend/domains/plm/production-change.model.json`，与 Go 核心测试使用相同文件。平台管理员通过[建模中心](../../docs/modeling.md)维护和发布模型。本体模型页只展示最新已发布 PLM，首次发布前展示内置示例。人员、组织与角色由管理 API 提供，第一版每个列表最多取前 100 条。登录态只保存在页面内存，刷新后需要重新登录。

工作台独立构建，与完整管理后台共享依赖锁和密码信封。工作台发布必须通过独立 ESLint、TypeScript、构建、Go 全量检查和登录验收。完整管理端沿用 `pnpm lint` 的全量检查，尚未清零的上游错误仍会阻止其发布。禁止用工作台镜像或检查记录代替管理后台的结果。

## 启动一轮

在开发工作区仓库根目录执行以下命令。源文件变更或修正后必须重新同步。

```bash
python3 scripts/cluster.py portal
python3 scripts/cluster.py status RUN_ID
```

首条命令增量同步并核对源码，准备本项目的依赖和密钥，然后提交两个 Job。将第二条命令中的 RUN_ID 替换为输出的编号。两项完成后在已核对身份的 k8s-master 上按顺序执行以下命令。每条须成功才运行下一条。

```bash
cd /workspace/ontology-agent-dev/runs/RUN_ID/src
export PYTHONDONTWRITEBYTECODE=1
python3 deployments/dev/release.py stage
python3 deployments/dev/release.py verify
python3 deployments/dev/release.py promote
```

- `stage` 在受限 Job 内打包镜像，使用本项目专属只读分发服务和摘要引用。镜像限当前节点开发使用。迁移 Job 执行 Ent 迁移和 GoWind 初始化，不启动对外监听。普通 API 不自动创建管理员。候选应用使用相同镜像，Nginx 提供静态工作台和 API 访问范围控制。
- `verify` 在集群 Chromium 中检查匿名拒绝、登录、模型详情、目录、建模表单、非法提交拒绝、离开提醒、退出和窄屏宽度。通过后核对本轮日志。已有账号使用 MFA 时应先提供支持 MFA 的验收流程。
- `promote` 先保存上一版选择器，再切换入口并运行真实 HTTPS 域名验收。公网检查失败时恢复上一版。检查入口实际后端和应用日志，再将不再使用的旧候选部署缩至零。不要删除数据卷。

## 身份与恢复

集群内的 `onto-bootstrap` Secret 保存首次管理员的初始凭据，仅供初始化和受控验收任务使用。账号为 `admin`，平台账号不填租户。仅向有权限的运维人员提供凭据，不写入仓库、截图或日志。修改管理员密码后，归档或替换初始化凭据，并为自动验收配置独立测试账号。

有权限的运维人员可在 k8s-master 的私密终端查收初始口令。请勿在共享终端、录屏或自动归档日志的会话中执行。

```bash
kubectl -n ontology-agent-dev get secret onto-bootstrap -o jsonpath='{.data.ONTOPANDA_ADMIN_PASSWORD}' | base64 --decode
printf '\n'
```

PostgreSQL、Redis 和 MinIO 各自使用独立 PVC 与 Secret。开发环境使用 local-path，节点磁盘仍存在单点风险。重建前备份数据库和数据卷。已部署系统不可删除和重建 `onto-runtime` 或存储 Secret 来轮换密钥。pgvector 向量检索尚未启用。

恢复静态维护页前确认原 `onto-entry` Deployment 处于 Ready。使用以下命令恢复，该操作不回退数据库。

```bash
kubectl -n ontology-agent-dev patch service onto-entry --type=merge -p '{"spec":{"selector":{"app":"onto-entry"}}}'
kubectl -n ontology-agent-dev get endpoints onto-entry
```

## 2026-12-13 建模中心验收

- 运行编号 `20261213-113311-465efc`。镜像摘要为 `sha256:00d226b4fcb2e638a10b1a76ceef2fada8f4d39e2c66baa5e4693f091da4c2f8`。本轮目录下的 `acceptance.txt` 保存 Job、端点、镜像和验收摘要。
- Go、工作台、打包、迁移、候选、真实公网六项 Job 均完成。隔离数据库验证成功写入、并发保护、版本摘要和历史回读。候选和公网 Chromium 验证登录、模型和目录、建模编辑、未保存提醒、无效提交与匿名拒绝。共享库验收完成后仅有 PLM 初始草稿，发布版本数为零。
- 旧版 `onto-20261213-111028-9fa5c6` 已缩至零。需要回退时先恢复副本并等待就绪，再切换入口。旧版仅提供内置 PLM 示例。

## 2026-12-13 实例中心验收

- 运行编号 `20261213-115016-2b413c`，镜像摘要 `sha256:5bb0bc7165ec4d29c74fd289390cfb85fa6ff03b0e7b73a3578f158f075516a2`。六个 Job 均通过。入口与候选端点、运行镜像摘要已核对。原建模中心部署 `onto-20261213-113311-465efc` 缩至零，回退时先恢复原副本并确认就绪。
- Go 集成测试检查字段类型、方向约束、并发修订、跨版本隔离、双向查询和解除重连。候选浏览器使用真实候选页面，在检查 Pod 内以独立 PostgreSQL 和测试服务完成模板发布、项目与任务创建、布尔值保存、关联、反向导航和解除。测试二进制仅置于本轮 `fixture/`，不进入服务镜像。临时服务仅绑定 Pod 回环地址，使用测试身份，不接收真实登录令牌。
- 真实候选服务和公网均核对匿名拒绝、平台管理员登录、实例中心访问和无效请求拒绝。验收后共享库只有初始 PLM 草稿，实例与关系记录均为零。操作步骤见[实例中心指南](../../docs/instances.md)。本轮验收摘要见运行目录 `acceptance.txt`。
