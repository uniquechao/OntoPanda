# OntoPanda · 企业本体中台

从一个工程问题开始做起。风筒的新电机通过了样机测试，能按计划切到量产吗？

系统要能说清哪些产品受影响、哪些条件已经满足、还缺谁的确认。新证据到达后，用户能看到哪些判断发生了变化，以及变化的原因。

**工程目标**　开发可运行的企业本体中台，把企业知识、业务定义、流程、会议过程、项目任务和产品资料关联起来，向人、应用和 Agent 提供可追溯的业务判断。PLM 是首个行业应用。

**当前阶段**　已接入 GoWind Admin 1.11.0 和 PLM 工程变更模型。当前可以校验模型中的对象字段、关系端点、路径方向和过滤字段，查询路径的终点类型。实例支持一跳关联查询。多跳影响计算、量产评审和 Agent 调度尚未实现。

**开发测试入口**　[onto.panda.chaoa.xyz](https://onto.panda.chaoa.xyz/) 已通往 Kubernetes 的 `ontology-agent-dev` 命名空间。已上线[GoWind Admin React 管理后台](frontend/admin/react/)，支持账号登录、模型搜索、属性与关系浏览、用户、组织和角色查询。平台管理员可在[建模中心](docs/modeling.md)维护对象类型、属性和关系，保存草稿、发布并查阅版本。在[实例中心](docs/instances.md)可录入实例，建立关联并沿图谱查询。平台管理员账号为 `admin`，租户留空。初始凭据由授权运维人员从集群 Secret 获取。[登录与发布说明](deployments/dev/README.md) · [部署清单与运维说明](deployments/README.md)

[系统管理功能设计与验收要求](docs/system-management.md)覆盖用户、组织、角色、菜单和权限。五个管理页面共用列表、编辑抽屉、批量操作和 Excel 导入导出。审计中心按操作人与对象检索变更。

[全局 Copilot 设计提案](docs/copilot.md)说明工作台如何传递当前页面范围、按登录用户权限查数和确认变更，以及如何与[岗位 Agent 和 Octo](docs/agent.md)协作。平台内选用 DeepSeek Harness。[OntoCLI 与外部 Agent 授权设计](docs/ontocli.md)提供设备登录、用户委托、短期令牌和通讯录只读查询。DeepSeek Harness、应用身份和写操作仍在设计阶段。

## 基础工程

- 后端使用 [Go + Kratos + Ent](backend/go.mod)，采用 PostgreSQL、Redis 和 S3 兼容对象存储。
- 前端使用 [React + TypeScript + Ant Design](frontend/admin/react/package.json)。复用用户、角色、组织、租户、菜单及 API 权限管理。
- 构建、开发运行、测试和部署统一使用 Kubernetes。集群依赖、密钥、启动入口及验收步骤见 [GoWind 接入记录](docs/gowind.md)。[上游许可证](LICENSE)。

## 工程入口

本机目录 `OntoPanda/` 是独立仓库，对应 [uniquechao/OntoPanda](https://github.com/uniquechao/OntoPanda)。保留 GoWind 的模块路径 `go-wind-admin`、模型格式标识 `ontology-agent/0.1` 与已有的集群命名空间。

| 目录 | 当前内容 |
| --- | --- |
| [backend/app/admin/service](backend/app/admin/service/) | GoWind 服务入口、身份、组织、权限和配置模板 |
| [backend/core](backend/core/) | 本体图结构校验和路径终点查询，预留运行时 |
| [backend/domains](backend/domains/) | PLM 工程变更模型和测试，预留企业共享定义 |
| [backend/application](backend/application/) 和 [backend/adapters](backend/adapters/) | 应用服务及外部系统的职责划分 |
| [backend/cmd/ontocli](backend/cmd/ontocli/) | 外部 Agent 命令行客户端，默认连接开发站的 HTTPS 接口 |
| [backend/cmd/scheduler](backend/cmd/scheduler/) | 独立 Agent 调度器设计，尚未启动 |
| [frontend/admin/react](frontend/admin/react/) | React 19 管理端，界面统一使用 [Ant Design 6 组件](frontend/admin/react/AGENTS.md) |
| [scripts](scripts/) 和 [deployments](deployments/) | 增量同步、集群验证脚本和开发入口配置 |

### 使用 ontocli

[公网工作台](https://onto.panda.chaoa.xyz/)已开放只读工具网关。使用集群 Go Job 产出的 Linux amd64 命令行程序。交互式终端执行登录，打开工作台顶栏「Agent 授权」，输入本人的设备码并确认。后续命令仅在有效授权内工作。

```sh
ontocli auth login --device
ontocli auth whoami --json
ontocli capabilities --json
ontocli users list --limit 10 --json
ontocli auth logout
```

给外部 Agent 使用时，按[委托指南](docs/ontocli.md)通过宿主签发短期凭据，并用 `ONTO_TOKEN_FILE` 指向单独的子令牌文件。不要向 Agent 提供管理端登录令牌。

### 启动集群检查

发布工作台使用 `python3 scripts/cluster.py release`，再按[管理端发布流程](deployments/dev/README.md)执行迁移、候选验证和公网切换。以下不带目标的命令检查完整 GoWind 管理后台。

在工程根目录使用 Python 3.9+、Git、rsync 和已信任目标主机的 SSH 密钥。工作区只发起同步和调度。

```bash
python3 scripts/cluster.py
python3 scripts/cluster.py status <runId>
```

将第二条命令的 `<runId>` 替换成首条命令输出的编号。两项 Job 使用同一份源码快照，具体范围和故障处理见[开发测试流程](docs/development.md)。脚本只负责部署前检查，应用发布还需要镜像仓库、数据库迁移、集群密钥和权限验收。

## 产品方向

建设可跨业务复用的本体智能体，以产品生命周期管理（PLM）作为首个应用。工程、制造、质量和采购人员围绕一张工程变更单协作，变更负责人作出最终决定。

| 能力 | 用户希望完成的事 | 开发顺序 |
| --- | --- | --- |
| 本体推理 | 询问影响范围，核对事实，解释规则，比较新旧结论 | 先跑通一张变更单 |
| 本体建模 | 从表、单据和业务人员的描述中提取对象与关系，由专家审核发布 | 先手工定义最小模型，再辅助生成 |
| 本体运营 | 从答不出、答错或口径不一致的问题中发现模型缺口 | 有真实评审记录后再做 |

Octo 承接人与智能体的分工和回执。PLM 等业务系统保留原始记录和正式审批权。第一版使用合成数据，在集群开发环境生成评审建议。

## 从哪里开始

**开发必读**　[开发、测试与部署强制流程](docs/development.md)。每次先增量同步至 K8s 主机，在该主机发起集群内编译和测试，再部署并完成集群内全流程验收。

技术选型和服务拆分见 [前后端框架与服务边界](docs/frameworks.md)，包含框架比较、模块数据归属和首次前后端联调方案。

1. [企业本体中台](docs/enterprise.md) 说明跨业务知识如何关联。[运行环境与沙盒](docs/platform.md) 说明技术边界。[PLM 应用架构](docs/architecture.md) 说明第一版评审流程。
2. 从 [引擎详细设计](docs/engine.md) 和 [PLM 模型草案](backend/domains/plm/production-change.model.json) 开始底层开发。[评审接口](docs/runtime.md) 和 [Agent 与 Octo](docs/agent.md) 定义上层调用方式。
3. [业务词汇](GLOSSARY.md) 和 [PLM 首版验收案例](docs/plm/ECN-101.md) 规定两轮评审的业务口径。
4. 按 [开发计划](docs/roadmap.md) 开始第一个任务。协作约定见 [AGENTS.md](AGENTS.md)。

第一次演示的成功标准是向同一张变更单追加一份“样机通过”的模拟报告，系统能更新样机结论、保留量产缺口，并给出可追溯的依据。
