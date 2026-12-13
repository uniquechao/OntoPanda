"""Provision namespaced dependencies from a verified snapshot, on k8s-master."""
import base64
import json
import secrets
import subprocess
from pathlib import Path

NS = "ontology-agent-dev"
K = ["kubectl", "-n", NS]


def kubectl(*args, data=None):
    return subprocess.check_output([*K, *args], input=data)


def put(obj, create=False):
    kubectl("create" if create else "apply", "-f", "-", data=json.dumps(obj).encode())


def resource(kind, name, **fields):
    return dict(apiVersion={"Deployment": "apps/v1", "NetworkPolicy": "networking.k8s.io/v1"}.get(kind, "v1"),
                kind=kind, metadata=dict(name=name, namespace=NS), **fields)


def secret(name, values):
    if not kubectl("get", "secret", name, "--ignore-not-found", "-o", "name"):
        put(resource("Secret", name, stringData=values), create=True)
    data = json.loads(kubectl("get", "secret", name, "-o", "json"))["data"]
    return {k: base64.b64decode(v).decode() for k, v in data.items()}


def keys():
    private = subprocess.check_output(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:3072"],
                                      stderr=subprocess.DEVNULL)
    public = subprocess.check_output(["openssl", "pkey", "-pubout"], input=private)
    return private.decode(), public.decode()


def provision():
    pg = secret("onto-postgres", dict(POSTGRES_DB="ontopanda", POSTGRES_USER="ontopanda",
                                      POSTGRES_PASSWORD=secrets.token_hex(24)))
    redis = secret("onto-redis", dict(REDIS_PASSWORD=secrets.token_hex(24)))
    oss = secret("onto-minio", dict(MINIO_ROOT_USER="onto" + secrets.token_hex(8),
                                    MINIO_ROOT_PASSWORD=secrets.token_hex(24)))
    secret("onto-bootstrap", dict(ONTOPANDA_ADMIN_PASSWORD="Op9!" + secrets.token_hex(16)))
    private, public = keys()
    jwt_private, jwt_public = keys()
    auth = secret("onto-runtime", dict(GOWIND_PASSWORD_RSA_PRIVATE_KEY=private,
                                      GWA_AUTH_JWT_PRIVATE_KEY=jwt_private, GWA_AUTH_JWT_PUBLIC_KEY=jwt_public,
                                      GOWIND_CRYPTO_KEY=secrets.token_hex(16)))
    pub = subprocess.check_output(["openssl", "pkey", "-pubout", "-outform", "DER"],
                                  input=auth["GOWIND_PASSWORD_RSA_PRIVATE_KEY"].encode())
    put(resource("ConfigMap", "onto-public", data={"login": base64.b64encode(pub).decode()}))
    config = {p.name: p.read_text() for p in Path("backend/app/admin/service/configs").glob("*.yaml")}
    dsn = "postgres://ontopanda:" + pg["POSTGRES_PASSWORD"] + "@postgres:5432/ontopanda?sslmode=disable"
    config["data.yaml"] = config["data.yaml"].replace('source: ""', f'source: "{dsn}"').replace(
        'password: ""', 'password: "' + redis["REDIS_PASSWORD"] + '"')
    config["server.yaml"] = config["server.yaml"].replace(
        'uri: ""', 'uri: "redis://:' + redis["REDIS_PASSWORD"] + '@redis:6379/0"').replace(
        "http://localhost:15888", "https://onto.panda.chaoa.xyz").replace('enable_logging: true', 'enable_logging: false')
    config["oss.yaml"] = config["oss.yaml"].replace(
        'access_key: ""', 'access_key: "' + oss["MINIO_ROOT_USER"] + '"').replace(
        'secret_key: ""', 'secret_key: "' + oss["MINIO_ROOT_PASSWORD"] + '"')
    # Versioned config, never export generated YAML or the private keys to the worktree.
    secret("onto-config-" + Path.cwd().parent.name, config)


def storage(name, image, port, path, size, args=None, env=None):
    labels = {"app": "onto-" + name, "tier": "storage"}
    put(resource("Service", name, spec=dict(selector=labels, ports=[dict(port=port)])))
    if not kubectl("get", "pvc", name, "--ignore-not-found", "-o", "name"):
        put(resource("PersistentVolumeClaim", name, spec=dict(storageClassName="local-path",
            accessModes=["ReadWriteOnce"], resources=dict(requests=dict(storage=size)))), create=True)
    container = dict(name=name, image=image, imagePullPolicy="IfNotPresent",
                     envFrom=[dict(secretRef=dict(name="onto-" + name))], args=args or [], env=env or [],
                     volumeMounts=[dict(name="data", mountPath=path)],
                     resources=dict(requests=dict(cpu="10m", memory="64Mi"), limits=dict(cpu="1", memory="1Gi")),
                     securityContext=dict(allowPrivilegeEscalation=False),
                     readinessProbe=dict(tcpSocket=dict(port=port), periodSeconds=3))
    pod = dict(automountServiceAccountToken=False, enableServiceLinks=False,
               securityContext=dict(seccompProfile=dict(type="RuntimeDefault")),
               containers=[container], volumes=[dict(name="data", persistentVolumeClaim=dict(claimName=name))])
    put(resource("Deployment", "onto-" + name, spec=dict(replicas=1, strategy=dict(type="Recreate"),
        selector=dict(matchLabels=labels), template=dict(metadata=dict(labels=labels), spec=pod))))


if __name__ == "__main__":
    if Path.cwd().parent.parent != Path("/workspace/ontology-agent-dev/runs") or Path.cwd().name != "src":
        raise SystemExit("Only run on the cluster host from a verified snapshot")
    if kubectl("config", "current-context").strip() != b"kubernetes-admin@kubernetes":
        raise SystemExit("Unexpected context")
    provision()
    put(resource("NetworkPolicy", "storage", spec={
        "podSelector": {"matchLabels": {"tier": "storage"}}, "policyTypes": ["Ingress"],
        "ingress": [{"from": [{"podSelector": {"matchLabels": {"db-access": "yes"}}}]}]}))
    storage("postgres", "postgres:17.12-alpine", 5432, "/var/lib/postgresql/data", "8Gi",
            env=[dict(name="PGDATA", value="/var/lib/postgresql/data/pgdata")])
    storage("redis", "hub.sensedeal.vip/library/redis:7.4.5", 6379, "/data", "1Gi",
            ["redis-server", "--appendonly", "yes", "--requirepass", "$(REDIS_PASSWORD)"])
    storage("minio", "minio/minio:RELEASE.2023-03-20T20-16-18Z", 9000, "/data", "8Gi", ["server", "/data"])
    print("OntoPanda dependencies provisioned")
