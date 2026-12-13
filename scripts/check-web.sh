#!/bin/sh
set -eu
cd frontend/admin/react
export NODE_OPTIONS=--max-old-space-size=4608
if [ -n "${RELEASE:-}" ]; then
    export npm_config_cache=/cache/npm
    export npm_config_store_dir=/cache/pnpm
fi
node --version
npm install --prefix /work/tools --no-fund --no-audit --fetch-retries=1 pnpm@11.0.0 @resvg/resvg-js@2.6.2 fflate@0.8.2 fontkit@2.0.4
NODE_PATH=/work/tools/node_modules node scripts/brand.cjs
export PATH=/work/tools/node_modules/.bin:$PATH
pnpm --version
pnpm install --frozen-lockfile --fetch-retries=2 --store-dir "${npm_config_store_dir:-/work/pnpm}"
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
if [ -z "${RELEASE:-}" ]; then
    VITE_PASSWORD_RSA_PUB=$(node -p "require('crypto').generateKeyPairSync('rsa',{modulusLength:2048}).publicKey.export({type:'spki',format:'der'}).toString('base64')")
fi
: "${VITE_PASSWORD_RSA_PUB:?missing public key}"
export VITE_PASSWORD_RSA_PUB
check pnpm run build
[ "$result" = 0 ] || exit "$result"
if [ -n "${RELEASE:-}" ]; then
    cp -R dist /output/web
fi
