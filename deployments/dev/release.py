"""Package, migrate, stage and promote the admin app from a single verified cluster run."""
import hashlib
import os
import re
import sys
import time
from prepare import NS, Path, json, kubectl, put, resource

OUT = Path.cwd().parent
RUN = OUT.name
BASE = OUT.parent.parent
REGISTRY = BASE / "images"
NGINX = "nginx@sha256:d2c11a1e63f200585d8225996fd666436277a54e8c0ba728fa9afff28f075bd7"
APP = "onto-" + RUN
SEC = dict(allowPrivilegeEscalation=False, capabilities=dict(drop=["ALL"]), readOnlyRootFilesystem=True)
NODE = "node:24-alpine"


def container(name, image, **other):
    return dict(name=name, image=image, imagePullPolicy="IfNotPresent", securityContext=SEC,
                resources=dict(requests=dict(cpu="10m", memory="64Mi"), limits=dict(cpu="2", memory="1536Mi")),
                **other)


def mount(name, path, writable=False):
    return dict(name=name, mountPath=path, readOnly=not writable)


def pod(containers, volumes, **kwargs):
    return dict(automountServiceAccountToken=False, enableServiceLinks=False,
                securityContext=dict(runAsNonRoot=True, runAsUser=1000, runAsGroup=1000,
                                     seccompProfile=dict(type="RuntimeDefault")),
                volumes=[dict(name=k, **v) for k, v in volumes.items()], containers=containers, **kwargs)


def deploy(name, spec, **labels):
    meta = dict(app=name, **labels)
    put(resource("Deployment", name, spec=dict(replicas=1, selector=dict(matchLabels=dict(app=name)),
        strategy=dict(type="Recreate"), template=dict(metadata=dict(labels=meta), spec=spec))))
    print(kubectl("rollout", "status", "deployment/" + name, "--timeout=120s").decode().strip(), flush=True)


def complete(name):
    status = json.loads(kubectl("get", "job", name, "-o", "json"))["status"]
    return status.get("succeeded") == 1


def run_job(prefix, spec, **labels):
    name = prefix + "-" + RUN
    spec["restartPolicy"] = "Never"
    if not kubectl("get", "job", name, "--ignore-not-found", "-o", "name"):
        job = resource("Job", name, spec=dict(backoffLimit=0, activeDeadlineSeconds=420,
            ttlSecondsAfterFinished=86400, template=dict(metadata=dict(labels=labels), spec=spec)))
        job["apiVersion"] = "batch/v1"
        put(job, create=True)
    for _ in range(150):
        state = json.loads(kubectl("get", "job", name, "-o", "json"))["status"]
        if state.get("failed"):
            raise SystemExit(name + " failed, inspect redacted pod logs")
        if state.get("succeeded"):
            print(name, "complete", flush=True)
            return name
        time.sleep(2)
    raise SystemExit(name + " pending")


def package():
    if not all(complete(f"onto-{kind}-{RUN}") for kind in ("go", "web")):
        raise SystemExit("Go and admin checks must succeed")
    REGISTRY.mkdir(exist_ok=True)
    os.chown(REGISTRY, 1000, 1000)
    code = Path("deployments/dev")
    put(resource("ConfigMap", "onto-distribution", data={"registry.cjs": (code / "registry.cjs").read_text()}))
    registry = container("distribution", NODE, command=["node", "/code/registry.cjs"],
        ports=[dict(containerPort=5000, hostIP="127.0.0.1", hostPort=29568)],
        readinessProbe=dict(httpGet=dict(path="/v2/", port=5000), periodSeconds=3),
        volumeMounts=[mount("repo", "/repo"), mount("script", "/code")])
    repo = dict(hostPath=dict(path=str(REGISTRY), type="Directory"))
    deploy("onto-distribution", pod([registry], dict(repo=repo, script=dict(configMap=dict(name="onto-distribution")))))
    put(resource("NetworkPolicy", "distribution", spec={"podSelector": {"matchLabels": {"app": "onto-distribution"}},
        "policyTypes": ["Ingress"], "ingress": [{"from": [{"ipBlock": {"cidr": "192.168.1.39/32"}}]}]}))
    build = container("image", NODE, command=["node", "/code/image.cjs"],
        env=[dict(name="RUN", value=RUN), dict(name="SOURCE", value=(OUT / "digest").read_text().split()[0])],
        volumeMounts=[mount("go", "/go"), mount("web", "/web"), mount("code", "/code"),
                      mount("repo", "/repo", True), mount("tmp", "/tmp", True)])
    spec = pod([build], dict(repo=repo, tmp=dict(emptyDir={}),
        go=dict(hostPath=dict(path=str(OUT / "go"), type="Directory")),
        web=dict(hostPath=dict(path=str(OUT / "web"), type="Directory")),
        code=dict(hostPath=dict(path=str(code.resolve()), type="Directory"))))
    job = run_job("onto-package", spec)
    digest = kubectl("logs", "job/" + job).decode().strip()
    if not re.fullmatch("sha256:[a-f0-9]{64}", digest):
        raise SystemExit("invalid image digest")
    image = "127.0.0.1:29568/ontopanda@" + digest
    (OUT / "image").write_text(image + "\n")
    print(image, flush=True)
    return image


def stage():
    for name in ("postgres", "redis", "minio"):
        kubectl("rollout", "status", "deployment/onto-" + name, "--timeout=60s")
    image = package()
    volumes = dict(config=dict(secret=dict(secretName="onto-config-" + RUN)), tmp=dict(emptyDir={}))
    api = container("api", image, envFrom=[dict(secretRef=dict(name="onto-runtime"))],
                    volumeMounts=[mount("config", "/app/configs"), mount("tmp", "/tmp", True)])
    seed = dict(api, env=[dict(name="ONTOPANDA_BOOTSTRAP", value="1")],
                envFrom=api["envFrom"] + [dict(secretRef=dict(name="onto-bootstrap"))])
    run_job("onto-migrate", pod([seed], volumes), **{"db-access": "yes"})
    api["readinessProbe"] = dict(tcpSocket=dict(port=7788), periodSeconds=3)
    put(resource("ConfigMap", APP, data={"nginx.conf": Path("deployments/dev/application.conf").read_text()}))
    volumes.update(site=dict(emptyDir={}), proxy=dict(configMap=dict(name=APP)), runtime=dict(emptyDir={}))
    init = container("assets", image, args=["--stage-web"], volumeMounts=[mount("site", "/site", True)])
    proxy = container("portal", NGINX, command=["nginx", "-c", "/proxy/nginx.conf", "-g", "daemon off;"],
        ports=[dict(name="http", containerPort=8080)], readinessProbe=dict(httpGet=dict(path="/", port=8080), periodSeconds=3),
        volumeMounts=[mount("site", "/site"), mount("proxy", "/proxy"), mount("runtime", "/tmp", True)])
    put(resource("NetworkPolicy", APP, spec={"podSelector": {"matchLabels": {"app": APP}},
        "policyTypes": ["Ingress"], "ingress": [{"ports": [{"protocol": "TCP", "port": 8080}]}]}))
    deploy(APP, pod([api, proxy], volumes, initContainers=[init]), **{"db-access": "yes"})
    put(resource("Service", APP, spec=dict(selector=dict(app=APP), ports=[dict(port=80, targetPort="http")])))
    print(f"Candidate http://{APP}", flush=True)


def promote():
    if not complete("onto-verify-" + RUN) or not complete("onto-grants-" + RUN):
        raise SystemExit("Candidate verification required")
    svc = json.loads(kubectl("get", "svc", "onto-entry", "-o", "json"))
    previous = svc["spec"]["selector"]
    if previous == {"app": APP}:
        return
    (OUT / "previous.json").write_text(json.dumps(previous))
    kubectl("patch", "svc", "onto-entry", "--type=json", "-p", json.dumps([
        dict(op="test", path="/spec/selector", value=previous), dict(op="replace", path="/spec/selector", value=dict(app=APP))]))
    try:
        verify(True)
    except BaseException:
        kubectl("patch", "svc", "onto-entry", "--type=json", "-p", json.dumps([
            dict(op="test", path="/spec/selector", value=dict(app=APP)), dict(op="replace", path="/spec/selector", value=previous)]))
        raise


def verify(public=False):
    url = "https://onto.panda.chaoa.xyz" if public else "http://" + APP
    name = "onto-public" if public else "onto-verify"
    cache = BASE / "cache/browser"
    cache.mkdir(exist_ok=True)
    os.chown(cache, 1000, 1000)
    setup = container("browser-tools", "node:22-bookworm-slim",
        command=["npm", "install", "--cache", "/cache", "--prefer-offline", "--prefix", "/tmp", "--no-audit", "--ignore-scripts", "--no-fund",
                 "playwright-core@1.53.2", "@sparticuz/chromium@138.0.2"],
        env=[dict(name="HOME", value="/tmp")], volumeMounts=[mount("tmp", "/tmp", True), mount("cache", "/cache", True)])
    runner = container("verify", "docker.1ms.run/library/node:22.16.0-bookworm", command=["sh", "/checks/verify.sh"],
        env=[dict(name="BASE_URL", value=url), dict(name="DEBUG", value="pw:browser"), dict(name="AWS_EXECUTION_ENV", value="AWS_Lambda_nodejs22.x"), dict(name="HOME", value="/tmp"),
             dict(name="ONTOPANDA_ADMIN_PASSWORD", valueFrom=dict(secretKeyRef=dict(name="onto-bootstrap", key="ONTOPANDA_ADMIN_PASSWORD")))],
        volumeMounts=[mount("checks", "/checks"), mount("tmp", "/tmp", True)])
    runner["resources"]["limits"]["memory"] = "2Gi"
    volumes = dict(tmp=dict(emptyDir={}), cache=dict(hostPath=dict(path=str(cache), type="Directory")),
                   checks=dict(hostPath=dict(path=str(Path("deployments/dev").resolve()), type="Directory")))
    # Give headless Chromium a Chinese font on the development node.
    fonts = Path('/usr/share/fonts/opentype/noto')
    if fonts.is_dir():
        volumes['cjk'] = dict(hostPath=dict(path=str(fonts), type="Directory"))
        runner["volumeMounts"].append(mount("cjk", "/usr/share/fonts/opentype/noto"))
    if public:
        volumes['cli'] = dict(hostPath=dict(path=str(OUT / 'go/app/bin'), type="Directory"))
        runner["volumeMounts"].append(mount("cli", "/cli"))
    containers = [runner]
    if not public:
        evidence = OUT / 'evidence'
        evidence.mkdir(exist_ok=True)
        os.chown(evidence, 1000, 1000)
        volumes['evidence'] = dict(hostPath=dict(path=str(evidence), type="Directory"))
        runner["volumeMounts"].append(mount("evidence", "/evidence", True))
        # Loopback-only test service and disposable database. Neither is packaged into the app.
        volumes.update(fixture=dict(hostPath=dict(path=str(OUT / "fixture"), type="Directory")),
                       scratch=dict(emptyDir={}), signal=dict(emptyDir={}))
        runner["volumeMounts"].append(mount("signal", "/signal", True))
        runner["command"] = ["sh", "-ec", "trap 'touch /signal/done' EXIT; sh /checks/verify.sh"]
        fixture = container("instance-check", "postgres:17.12-alpine",
            command=["sh", "-ec", """
                export PGDATA=/tmp/pg PGHOST=/tmp
                initdb -A trust -U postgres >/dev/null
                pg_ctl -w -o '-k /tmp -h 127.0.0.1' start
                createdb -U postgres ontopanda_test
                psql -U postgres -d ontopanda_test -v ON_ERROR_STOP=1 -f /fixture/schema.sql
                ONTO_BROWSER_TEST=1 /fixture/instance.test -test.run '^TestInstanceBrowserServer$' -test.v
                pg_ctl -w -m fast stop
            """], volumeMounts=[mount("fixture", "/fixture"), mount("scratch", "/tmp", True), mount("signal", "/signal")])
        fixture["securityContext"] = dict(SEC, runAsUser=70)
        containers.append(fixture)
    if not public:
        grants = container("grants", "docker.1ms.run/library/node:22.16.0-bookworm",
            command=["node", "/checks/check-grants.cjs"],
            envFrom=[dict(secretRef=dict(name="onto-directory-acceptance"))],
            env=[dict(name="BASE_URL", value=url),
                 dict(name="LOGIN_KEY", valueFrom=dict(configMapKeyRef=dict(name="onto-public", key="login")))],
            volumeMounts=[mount("checks", "/checks")])
        run_job("onto-grants", pod([grants], dict(checks=volumes["checks"])))
    job = run_job(name, pod(containers, volumes, initContainers=[setup]))
    (OUT / (name + ".log")).write_bytes(kubectl("logs", "job/" + job, "-c", "verify"))


if __name__ == "__main__":
    if BASE != Path("/workspace/ontology-agent-dev") or Path.cwd().name != "src" or (OUT / "target").read_text().strip() != "admin":
        raise SystemExit("Expected verified admin run")
    if kubectl("config", "current-context").strip() != b"kubernetes-admin@kubernetes":
        raise SystemExit("Wrong context")
    if hashlib.sha256((OUT / "manifest.sha256").read_bytes()).hexdigest() != (OUT / "digest").read_text().split()[0]:
        raise SystemExit("Manifest mismatch")
    {"stage": stage, "verify": verify, "promote": promote}[sys.argv[1]]()
