#!/bin/sh
set -eu
cd frontend/admin/react
export NODE_OPTIONS=--max-old-space-size=4608
node --version
npm install --prefix /work/tools --no-fund --no-audit --fetch-retries=1 pnpm@11.0.0
export PATH=/work/tools/node_modules/.bin:$PATH
pnpm --version
pnpm install --frozen-lockfile --fetch-retries=1
# Keep each check visible and return failure if any check fails.
result=0
check() {
    if "$@"; then
        echo "PASS $*"
    else
        echo "FAIL $*"
        result=1
    fi
}
check pnpm lint
check pnpm typecheck
check node --check scripts/check-list-heights.mjs
# This build only verifies bundling. Deployed images require the real public key.
VITE_PASSWORD_RSA_PUB=$(node -p "require('crypto').generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')")
export VITE_PASSWORD_RSA_PUB
check pnpm run build
exit "$result"
