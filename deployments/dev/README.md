# OntoPanda 管理后台发布

当前开发集群使用单节点 Kubernetes。公网域名指向 `onto-entry` 的固定 ClusterIP。候选服务各自使用独立的 Deployment 和 ClusterIP。切换只更新主 Service 的 selector。

## 可发布的范围

正式入口位于 `frontend/admin/react/src/main.tsx`。它使用 React 19、Ant Design 6、GoWind 登录信封、用户身份和 Casbin 策略。PLM 内置示例取自 `backend/domains/plm/production-change.model.json`，与 Go 核心测试使用相同文件。平台管理员通过[建模中心](../../docs/modeling.md)维护和发布模型。本体模型页只展示最新已发布 PLM，首次发布前展示内置示例。人员、组织与角色由管理 API 提供，第一版每个列表最多取前 100 条。登录态只保存在页面内存，刷新后需要重新登录。

GoWind Admin React 是唯一前端入口。使用正式包执行整包 ESLint、类型检查和生产构建，后端全量检查通过后才会打包。登录时读取 `me`，平台管理员另取 `perm-codes`。菜单和权限目录只允许 GET。禁止使用原有 portal 快照或上游参考代码作为正式后台的验收结果。

## 启动一轮

在开发工作区仓库根目录执行以下命令。源文件变更或修正后必须重新同步。

```bash
python3 scripts/cluster.py release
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

## 2026-12-13 GoWind Admin React 正式入口

- 运行编号 `20261213-122210-631042`，镜像摘要 `sha256:5942e9ed2beb1ef2c2781cc38458df22395724dc1c70ab911b7244122d059000`。在 `ontology-agent-dev` 中完成 Go、管理端、打包、迁移、候选及公网六项 Job。核对过 `onto-entry` 实际端点和运行镜像。验收摘要保存在本轮运行目录的 `acceptance.txt`。
- 正式管理端完成全量 Lint、类型检查和生产构建。用户、组织、角色、菜单和权限目录只读。未接入的上游模块归档于 `frontend/upstream`，不参与当前构建和验收。
- 候选环境模拟受限身份，验证菜单隐藏和路由直达返回 403 页面。在独立 PostgreSQL 中验证模板发布、实例保存、关联和解除。公网 Chromium 验证真实登录、系统目录、侧栏、主题、页签历史、建模离开保护、实例访问、移动导航及退出后回退保护。验收后共享库仍为 PLM 初始草稿，已发布版本、实例和关系均为零。
- 原入口部署 `onto-20261213-115016-2b413c` 和上一候选部署 `onto-20261213-121805-f82cdc` 均缩至零。如需回退，先恢复原入口部署副本并确认就绪，再切换入口。

## 2026-12-13 首页看板与开发者菜单

- 运行编号 `20261213-124607-cabf0a`，镜像摘要 `sha256:943f86f6dc0626525740a309a4caf12be75f73c368f4120a72bf6bee1bc35e07`。六个 Job 均完成，`onto-entry` 端点和运行镜像已核对，摘要见本轮运行目录 `acceptance.txt`。
- 候选与公网浏览器均验证了首页固定、对象关联明细联动、SVG 加载、标志返回首页、本体模型无重复标题、桌面 12 px 与移动端 8 px 留白、模板筛选及详情、表单校验和图标搜索。候选模拟受限身份，确认开发者菜单隐藏。共享库仍为 PLM 初始草稿，发布版本、实例和实例关联均为零。当前首页显示内置示例，发布后实例统计的非空分支未在公网验证。
- 旧部署 `onto-20261213-122210-631042` 已缩至零。回退时先恢复副本并等待就绪，再切换服务选择器。

## 2026-12-13 供货登录页与开发者示例

- 运行编号 `20261213-132007-ebe5ac`，镜像摘要 `sha256:a2f2970a2613a116bb4e576cb593896e8f4e3982a8857ca9702037511d22d9ab`。Go、前端、打包、迁移、候选与公网六项集群任务均通过。入口与候选服务端点一致，镜像摘要已复核。原入口 `onto-20261213-124607-cabf0a` 已缩至零，回退前须恢复副本并确认就绪。
- Chromium 在候选环境和公网验证了熊猫标志、供货演练三站、滚动时表单定位、减少动态效果、手机视口、登录、权限与业务回归。开发者示例覆盖分页、抽屉、分类树、批量删除、主从详情、分步校验、搜索下拉、多选、标签、状态、日期和反馈。Markdown 验收核对预览、任务状态、视图切换和文件下载内容。
- 本轮 `acceptance.txt` 归档结果，`evidence/` 保存无凭据的登录前截图和演示组件区截图。浏览器容器只读挂载节点 Noto 字体以显示中文。共享库保持初始 PLM 草稿，无已发布版本及实例和关系。手机测试使用 Chromium 模拟视口。

## 2026-12-13 熊猫品牌资源与加载动画

- 运行编号 `20261213-142050-84f03c`，镜像摘要 `sha256:041746069cf88c96dc6cd86dd66b9f8f6ea6fd0090963921ca51dbdd9c14a8c2`。六个 Job 通过，核对入口端点、候选端点和 Pod 镜像摘要。原部署 `onto-20261213-132007-ebe5ac` 已缩至零。回退时先恢复其副本并检查就绪。
- Web Job 只读挂载节点 `/usr/share/fonts/opentype/noto` 到 `/fonts`，需提供 `NotoSansCJK-Medium.ttc`。产物包含中文轮廓、透明图、桌面图标、分享封面、加载动画和 ZIP。静态资源路径启用脚本、样式和 SVG 的 gzip。使用说明见[品牌资源与加载动画](../../frontend/admin/react/README.md#品牌资源与加载动画)。
- 候选检查首屏挂载前的加载图。候选与公网 Chromium 验证深浅版本、PNG/SVG 透明像素、熊猫白脸、链扣镂空、动画及减少动态效果，公网点击下载 ZIP 并核对文件内容。同时回归登录、权限、开发者页面、建模、实例、移动导航和退出。运行目录保存 `acceptance.txt` 和 `evidence/`。

## 2026-12-13 登录页标志与开发者品牌设计

- 运行编号 `20261213-143226-62e634`，镜像摘要 `sha256:2531dac0cd1db84eefeab6ed38e36efcb338ab762f0216534aa2e8fbb2f43271`。六个 Job 均通过，已核对入口、Pod 镜像和运行目录 `acceptance.txt`。原部署 `onto-20261213-142050-84f03c` 已缩至零，回退前先恢复副本并等待就绪。
- 候选与公网 Chromium 按实际桌面和手机显示尺寸检查登录页透明底、双耳白色边缘和亮蓝耳心、字标与插画间距，以及登录表单可用性。平台管理员进入 `/developer/brand` 检查九款资源、深浅版本与 ZIP 内容，原 `/developer/icons` 继续提供图标检索。截图存于运行目录 `evidence/`。

## 2026-12-13 登录页标志取消白色外沿

- 运行编号 `20261213-144515-9598f8`，镜像摘要 `sha256:e9a0fb69644a1891e343a263cb4a628861b9574bcecfc5d58bd992058cb1ec17`。六个 Job 通过，入口与运行镜像已核对，上一版 `onto-20261213-143226-62e634` 缩至零。
- 登录页和品牌资源中的 `horizontal-login` 保留放大尺寸、白色脸部、白字与亮蓝耳心。候选和公网浏览器检查桌面与手机尺寸、耳外透明度、SVG 与 PNG 的头部和链扣边缘，以及 ZIP 下载。验收记录见运行目录 `acceptance.txt`。

### 系统管理和验收账号

- 运行 `20261213-153945-0e795a` 在 K8s 独立 PostgreSQL 测试库验证了五类资源的新建、改名回读、停用与删除、调岗、重置密码、旧修订拒绝、跨租户拒绝、全域查看和本组编辑组合、撤权后的写入拒绝、Excel 预检和审计检索。
- 候选 Chromium 用例在回环测试服务执行组织创建、历史回读、导出当前筛选结果、批量停用和审计中心联查。Markdown 演示使用 [GitHub 的 markdown-toolbar-element](https://github.com/github/markdown-toolbar-element)，加粗、分栏、预览与文件下载进入浏览器回归。
- 账号 Job `onto-accounts-75f1-20261213-153945-0e795a` 已核对四个开发站账号的本人资料、可见范围与退出操作。[验收账号说明](../../docs/system-management.md)标明角色、分组及交付方式。该 Job 独立于版本发布，由运维在有明确建号要求时执行，普通回归不创建用户。
- 公网 HTTPS 回归完成，入口与候选服务端点一致。构建、打包、迁移、候选回归、账号和公网回归共七项任务均成功。运行目录的 `acceptance.txt` 保存了镜像摘要与验收结果。

## ontocli 与工具网关公网验收

本轮 `20261213-170415-83cfbc` 生成的镜像为 `sha256:9322737405ecc75461f0ee189ff0358eb4b89ec7ebdb6f3abf534ff218a30dc9`。候选 Pod 两个容器就绪，迁移、Go、React、镜像、四账号权限和候选浏览器共六项 Job 通过。公网入口已切换至本轮版本。第七项 Job `onto-public-20261213-170415-83cfbc` 已通过，包括真实 HTTPS 下的 CLI 授权、查询、拒绝再次委托和撤销验证。旧部署 `onto-20261213-153945-0e795a` 已缩至零副本。如需回退，先将该部署恢复为一个副本并核对就绪状态和端点，再切换入口。

- 运行目录的 `go/app/bin/ontocli` 和 `ontocli.sha256` 为 Linux amd64 程序和校验值。账号和令牌均不随程序分发。见[使用指南](../../docs/ontocli.md)。
- 候选验证新增 `onto-grants` Job，依赖已有的 `onto-directory-acceptance` Secret 和四个合成账号。任务只针对本轮候选服务执行，读取网页和 Agent 结果并比较编号，结束前撤销授权。验证不创建用户或改变角色。浏览器另外验证设备码、本人确认、撤销和匿名拒绝。
- 切换前应确认入口仍是预期版本及共享公网发布已获授权。公网验收使用本轮 Linux 可执行文件登录、签发短期子令牌、读取工具和分页、拒绝再次委托、网页撤销并验证父子令牌均失效。失败按原发布流程恢复旧入口。证据保存在运行目录 `acceptance.txt`。
