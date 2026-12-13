"""Synchronize this checkout and submit validation jobs. No local build steps."""

import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import sys

NS = "ontology-agent-dev"
HOST = "root@222.128.26.227"
SSH = ["ssh", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=12", "-p", "30210"]
BASE = "/workspace/" + NS
WORK = BASE + "/worktrees/main"
RUN = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(3)
OUT = BASE + "/runs/" + RUN
IMAGES = {"go": "golang:1.26.11-alpine", "web": "node:24-alpine"}
PUBLIC_ENV = {"backend/.env", "frontend/admin/react/.env", "frontend/admin/react/.env.development",
              "frontend/admin/react/.env.production"}


def remote(command, data=None):
    subprocess.run([*SSH, HOST, "set -eu\n" + command], input=data, check=True)


def sources():
    files = subprocess.check_output(["git", "ls-files", "-co", "--exclude-standard", "-z"])
    paths, manifest = [], []
    for raw in sorted(set(files.split(b"\0")) - {b""}):
        path = Path(os.fsdecode(raw))
        if path.is_symlink() or path.is_absolute() or ".." in path.parts or any(c in raw for c in b"\\\n\r"):
            sys.exit(f"Unsafe path {path}")
        if not path.exists():
            continue
        if (path.name.startswith(".env") and str(path) not in PUBLIC_ENV
                or path.name in {"kubeconfig", ".npmrc", "id_rsa", "id_ed25519", ".netrc"}
                or path.suffix in {".pem", ".key", ".pfx", ".p12", ".kubeconfig"}
                or set(path.parts) & {".git", ".ssh", ".kube", "secrets", ".secrets", "node_modules", "dist"}):
            sys.exit(f"Refusing protected path {path}")
        body = path.read_bytes()
        if b"PRIVATE " + b"KEY-----" in body:
            sys.exit(f"Refusing private key in {path}")
        paths.append(raw + b"\0")
        manifest.append(hashlib.sha256(body).hexdigest().encode() + b"  " + raw + b"\n")
    return b"".join(paths), b"".join(manifest)


def snapshot():
    paths, manifest = sources()
    revision = subprocess.run(["git", "rev-parse", "--verify", "-q", "HEAD"], capture_output=True)
    commit = revision.stdout.decode().strip() or "unborn"
    remote(f"""
        test "$(hostname -s)" = k8s-master
        ip -o -4 addr show | grep -q ' 192\\.168\\.1\\.39/'
        test "$(kubectl config current-context)" = kubernetes-admin@kubernetes
        kubectl -n {NS} get namespace {NS}
        kubectl describe node k8s-master | grep -A 5 'Allocated resources'
        mkdir -p {BASE}/runs {WORK}
        mkdir {OUT}
        mkdir {WORK}/lock
    """)
    try:
        remote(f"""
            cd {WORK}
            mkdir src
            echo {commit} > {OUT}/commit
            cat > {OUT}/manifest.sha256
        """, manifest)
        args = ["rsync", "-dltpciz", "--chmod=Du=rwx,Dgo=rx,Fu=rwX,Fgo=rX",
                "--from0", "--files-from=-", "--copy-dest=" + WORK + "/previous",
                "-e", shlex.join(SSH), "./", f"{HOST}:{WORK}/src/"]
        remote(f"cd {WORK}; if [ ! -e previous ]; then mkdir -p empty; ln -s empty previous; fi")
        preview = subprocess.check_output([*args[:1], "--dry-run", *args[1:]], input=paths)
        transfers = [line for line in preview.splitlines() if line.startswith(b"<f")]
        print(f"Preview {len(transfers)} file transfers", flush=True)
        for entry in transfers[:8]:
            print(entry.decode(errors="replace"), flush=True)
        changes = subprocess.check_output(args, input=paths)
        remote(f"""
            cd {WORK}/src
            cat > {OUT}/rsync.log
            export LC_ALL=C
            find . -type f -printf '%P\\0' | sort -z | xargs -0 sha256sum > {OUT}/actual.sha256
            cmp {OUT}/manifest.sha256 {OUT}/actual.sha256
            cd {OUT}
            sha256sum manifest.sha256 | tee digest
            if [ -f {WORK}/previous/../manifest.sha256 ]; then
                diff -u {WORK}/previous/../manifest.sha256 manifest.sha256 > changes.diff || test $? = 1
            fi
            mv -T {WORK}/src src
            ln -sfnT {OUT}/src {WORK}/previous
        """, changes)
    finally:
        remote(f"rmdir {WORK}/lock")


def job(kind):
    name = f"onto-{kind}-{RUN}"
    container = {
        "name": kind, "image": IMAGES[kind], "imagePullPolicy": "IfNotPresent",
        "command": ["sh", "-ec", f"cp -R /src/. /work/; cd /work; sh scripts/check-{kind}.sh"],
        "env": [{"name": "HOME", "value": "/work"}],
        "resources": {"requests": {"cpu": "20m", "memory": "128Mi"},
                      "limits": {"cpu": "4", "memory": "6Gi"}},
        "securityContext": {"allowPrivilegeEscalation": False, "capabilities": {"drop": ["ALL"]}},
        "volumeMounts": [{"name": "input", "mountPath": "/src", "readOnly": True},
                         {"name": "work", "mountPath": "/work"}],
    }
    volumes = []
    if kind == "web":
        volumes.append({"name": "fonts", "hostPath": {"path": "/usr/share/fonts/opentype/noto", "type": "Directory"}})
        container["volumeMounts"].append({"name": "fonts", "mountPath": "/fonts", "readOnly": True})
    if RELEASE or GENERATE:
        for volume, dest, source in [
            ("artifacts", "/output", OUT + "/" + kind),
            ("cache", "/cache", BASE + "/cache/" + kind),
        ]:
            container["volumeMounts"].append({"name": volume, "mountPath": dest})
            volumes.append({"name": volume, "hostPath": {"type": "Directory", "path": source}})
        container["env"].append({"name": "RELEASE", "value": RUN})
        if kind == "go" and RELEASE:
            container["volumeMounts"].append({"name": "fixture", "mountPath": "/fixture"})
            volumes.append({"name": "fixture", "hostPath": {"path": OUT + "/fixture", "type": "Directory"}})
        if kind == "web":
            container["env"].append({"name": "VITE_PASSWORD_RSA_PUB", "valueFrom": {
                "configMapKeyRef": {"name": "onto-public", "key": "login"}}})
    pod = {
        "automountServiceAccountToken": False, "restartPolicy": "Never",
        "securityContext": {"runAsUser": 1000, "runAsNonRoot": True, "seccompProfile": {"type": "RuntimeDefault"}},
        "containers": [container],
        "volumes": volumes + [{"name": "input", "hostPath": {"path": OUT + "/src", "type": "Directory"}},
                    {"name": "work", "emptyDir": {}}],
    }
    if kind == "go" and not GENERATE:
        container["command"][-1] = """trap 'touch /work/.finished' EXIT
            for i in $(seq 1 90); do test ! -e /work/.pgready || break; sleep 1; done
            test -e /work/.pgready
            """ + container["command"][-1]
        pod["containers"].append({
            "name": "testdb", "image": "postgres:17.12-alpine", "imagePullPolicy": "IfNotPresent",
            "securityContext": dict(container["securityContext"], runAsUser=70),
            "volumeMounts": [{"name": "work", "mountPath": "/work"}],
            "resources": {"requests": {"cpu": "10m", "memory": "32Mi"}, "limits": {"cpu": "1", "memory": "384Mi"}},
            "command": ["sh", "-ec", """
                export PGDATA=/tmp/testdb PGHOST=/tmp
                initdb -A trust -U postgres >/dev/null
                pg_ctl -w -o '-k /tmp -h 127.0.0.1 -p 5432' start
                createdb -U postgres ontopanda_test
                touch /work/.pgready
                while test ! -e /work/.finished; do sleep 1; done
                pg_ctl -m fast -w stop
            """],
        })
    return {"apiVersion": "batch/v1", "kind": "Job", "metadata": {"name": name, "namespace": NS},
            "spec": {"backoffLimit": 0, "activeDeadlineSeconds": 1800, "ttlSecondsAfterFinished": 86400,
                     "template": {"metadata": {"labels": {"ontopanda-run": RUN}}, "spec": pod}}}


def status(run):
    if not re.fullmatch(r"\d{8}-\d{6}-[0-9a-f]{6}", run):
        sys.exit("Invalid run ID")
    remote(f"""
        cd {BASE}/runs/{run}
        cat digest
        kubectl -n {NS} get -f jobs.json -o wide
        kubectl -n {NS} get pods -l ontopanda-run={run} -o wide
        result=0
        for kind in go web; do
            job=onto-$kind-{run}
            kubectl -n {NS} get job "$job" -o json > "$kind.status.json"
            kubectl -n {NS} logs job/"$job" -c "$kind" --tail=12 || true
            state=$(kubectl -n {NS} get job "$job" -o jsonpath='{{.status.conditions[?(@.status=="True")].type}}')
            case "$state" in
                *Complete*) ;;
                *Failed*) result=1 ;;
                *) if [ "$result" = 0 ]; then result=2; fi ;;
            esac
        done
        exit "$result"
    """)


GENERATE = sys.argv[1:] == ["generate"]
RELEASE = sys.argv[1:] == ["release"]


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "status":
        return status(sys.argv[2])
    if len(sys.argv) != 1 and not (RELEASE or GENERATE):
        sys.exit("Usage: python3 scripts/cluster.py [generate | release | status RUN_ID]")
    os.chdir(Path(__file__).resolve().parents[1])
    print(f"OntoPanda {RUN}", flush=True)
    snapshot()
    if GENERATE:
        remote(f"install -d -o 1000 -g 1000 -m 0755 {OUT}/go {BASE}/cache/go")
        generator = job("go")
        generator["metadata"]["name"] = "onto-generate-" + RUN
        pod = generator["spec"]["template"]["spec"]
        pod["containers"][0]["command"][-1] = "cp -R /src/. /work/; cd /work; sh scripts/generate-model.sh"
        pod["initContainers"] = [{
            "name": "buf", "image": IMAGES["web"], "imagePullPolicy": "IfNotPresent",
            "command": ["sh", "-ec", "export HOME=/work; npm install --prefix /work/cli --no-fund --no-audit @bufbuild/buf-linux-x64@1.50.0; cp /work/cli/node_modules/@bufbuild/buf-linux-x64/bin/buf /work/buf; chmod +x /work/buf; /work/buf --version"],
            "volumeMounts": [{"name": "work", "mountPath": "/work"}],
            "resources": {"requests": {"cpu": "10m", "memory": "32Mi"}, "limits": {"cpu": "1", "memory": "512Mi"}},
            "securityContext": pod["containers"][0]["securityContext"],
        }]
        remote(f"cd {OUT}; cat > jobs.json; kubectl -n {NS} create -f jobs.json", json.dumps(generator).encode())
        return
    if RELEASE:
        remote(f"""
            cd {OUT}/src
            python3 deployments/dev/prepare.py
            echo admin > {OUT}/target
            install -d -o 1000 -g 1000 -m 0755 {OUT}/web {OUT}/go {OUT}/fixture {BASE}/cache/web {BASE}/cache/go
        """)
    jobs = {"apiVersion": "v1", "kind": "List", "items": [job(k) for k in IMAGES]}
    remote(f"cd {OUT}; cat > jobs.json; kubectl -n {NS} create -f jobs.json", json.dumps(jobs).encode())


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as exc:
        sys.exit(exc.returncode)
