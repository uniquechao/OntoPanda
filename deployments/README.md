# OntoPanda 开发测试入口

每轮开发验证必须遵循[开发测试流程](../docs/development.md)，先同步，后集群编译测试、部署和完整验收。本文的网关排查命令仅用于运维诊断。

2026-12-13 已从集群主机和网关访问 [onto.panda.chaoa.xyz](https://onto.panda.chaoa.xyz/)，HTTP 301 转 HTTPS，证书验证通过，首页 HTTP 200。当前公网根路径直接进入 [OntoPanda GoWind 管理后台](https://onto.panda.chaoa.xyz/)。入口已开放 GoWind 登录、受保护的 PLM 模型、平台管理员建模与实例中心及用户、组织、角色、菜单、权限只读目录。系统管理写操作和 Agent 执行尚未开放。

2026-12-13 发布记录对应提交 `ef91f58` 和运行 `20261213-111028-9fa5c6`。镜像摘要为 `sha256:dcb536d0a544a50fa5e3d9f65eea93c54dbb0d2059b1777fb1e77eb59c1e8403`。Go、工作台、镜像、迁移、候选和公网六个 Job 均通过。公网访问受保护接口时未登录返回 401，登录、资料、模型、用户、角色、组织、退出返回 200。核对数据为 1 个用户、2 个角色，组织目录为空。详见[操作手册](dev/README.md)，验收记录保存于集群主机的 `/workspace/ontology-agent-dev/runs/20261213-111028-9fa5c6/acceptance.txt`。

## 长期连接约定

- 网关为当前工作区所在主机 srv1895439，直接使用本机 Nginx 和 systemd。域名本次实测解析为 93.188.164.78，后续以实际 DNS 与主机地址为准。
- 集群 SSH 使用 `ssh -p 30210 root@222.128.26.227`，使用当前环境已有密钥认证。登录后核对主机 k8s-master、节点内网 192.168.1.39 和集群上下文。公网端口经映射，不据此推断内部监听端口。禁止将密码、私钥、令牌或 kubeconfig 提交到工程。
- 单节点 Kubernetes v1.27.9，工作命名空间 `ontology-agent-dev`，每次显式指定命名空间，不修改默认上下文。现有其他系统的域名和服务独立维护，不能复用其他系统的端口或隧道。
- 本次节点可分配 CPU 为 20 核，创建入口前仅余 1m 可申请，入口部署后 requests 达到 100%。这是调度预留，和实时 CPU 使用率不同。扩容或调整资源预算后再安排常驻应用及集群构建。当前没有注册 RuntimeClass，Agent 强隔离沙盒仍待配置。

## 访问路径

```text
https://onto.panda.chaoa.xyz
  → srv1895439 / Nginx TLS
  → 127.0.0.1:15082 / onto-tunnel.service
  → SSH 到 k8s-master
  → 10.96.3.195:80 / ontology-agent-dev / onto-entry
  → 当前工作台 Pod :8080 → 本 Pod 内 GoWind API :7788
```

[命名空间](dev/namespace.yaml) 已创建。[初始维护页资源](dev/entry.yaml) 含 ClusterIP Service、ConfigMap 和 Deployment。重新应用该文件会将入口切回维护页。入口服务没有新开公网 NodePort。当前副本数为 1，采用 Recreate 方式更新，替换时会有短暂中断。更新网页后等待 ConfigMap 挂载刷新，修改 Nginx 配置后需重新加载或重启部署。

[工具链检查](dev/toolchain-check.yaml) 使用临时 Job，串行确认了 Go 1.26.11、Node.js 24.22.3 可在集群运行。检查任务已清理，这次没有编译应用。重新执行前先检查资源余量。

## 网关维护

- [隧道配置](gateway/onto-tunnel.service) 安装于 `/etc/systemd/system/onto-tunnel.service`，已启用自启动和故障重启。只监听本机回环地址，不再重复启动手工隧道。
- [主站配置](gateway/onto.panda.chaoa.xyz.conf) 位于 `/etc/nginx/sites-available/`，由 sites-enabled 软链启用。[HTTP 引导配置](gateway/onto-http.bootstrap.conf) 仅用于初次签发，不能与主站重复启用。
- Certbot 使用现有 webroot `/var/www/html` 和 certbot.timer，续期后由网关已有的部署钩子校验并重载 Nginx。证书私钥仅由网关管理。本次证书有效期至 2027-03-13，未模拟续期。
- 保留 onto-entry Service 的 ClusterIP。未来可将其后端切到已验收的应用入口，再通过同源路由分别处理前端、/admin/ 和 /events。如果 Service 重建后 IP 变化，先核对新地址，再同步更新单独的隧道配置、重载 systemd 并重启该隧道。

## 只读排查

在网关执行以下命令，按集群、隧道和域名三段定位。

```bash
ssh -p 30210 root@222.128.26.227 'hostname; kubectl -n ontology-agent-dev get deploy,svc,pods; kubectl -n ontology-agent-dev get endpoints onto-entry'
sudo systemctl status onto-tunnel.service --no-pager
sudo journalctl -u onto-tunnel.service -n 30 --no-pager
curl --noproxy '*' -fsS http://127.0.0.1:15082/healthz
curl --noproxy '*' -fsSL -o /dev/null -w '%{http_code} %{url_effective}\n' http://onto.panda.chaoa.xyz/
```
