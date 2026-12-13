"""Explicitly provision or recheck four development acceptance users via the internal candidate service."""
import base64
import secrets
from release import APP, RUN, container, mount, pod, run_job, complete
from prepare import NS, Path, kubectl, put, resource

if NS != 'ontology-agent-dev' or not complete('onto-verify-' + RUN):
    raise SystemExit("Only verified development candidates")
secret = 'onto-directory-acceptance'
if not kubectl('get', 'secret', secret, '--ignore-not-found', '-o', 'name'):
    values = {'DEMO_' + code: base64.b64encode(('Xa9!' + secrets.token_urlsafe(20)).encode()).decode() for code in ['MEMBER','TEAM','READER','EDITOR']}
    put(resource('Secret',secret,type='Opaque',data=values),create=True)
checks = dict(hostPath=dict(path=str(Path('deployments/dev').resolve()),type="Directory"))
task = container('provision', 'docker.1ms.run/library/node:22.16.0-bookworm',command=['node','/checks/accounts.cjs'],
    envFrom=[dict(secretRef=dict(name=secret))],
    env=[dict(name='BASE_URL',value='http://'+APP),
         dict(name='LOGIN_KEY',valueFrom=dict(configMapKeyRef=dict(name='onto-public',key='login'))),
         dict(name='ONTOPANDA_ADMIN_PASSWORD',valueFrom=dict(secretKeyRef=dict(name='onto-bootstrap',key='ONTOPANDA_ADMIN_PASSWORD')))],
    volumeMounts=[mount("checks","/checks")])
run_job('onto-accounts-'+secrets.token_hex(2),pod([task],dict(checks=checks)))
