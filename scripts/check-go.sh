#!/bin/sh
set -eu
cd backend
export CGO_ENABLED=0 GOMAXPROCS=4 GOTOOLCHAIN=local
export GOPATH=/work/go GOCACHE=/work/go-build
export GOPROXY='https://goproxy.cn|https://proxy.golang.org'
if [ -n "${RELEASE:-}" ]; then
    export GOPATH=/cache/go GOCACHE=/cache/build
fi
go version
go test -v ./core/... ./domains/...
ONTO_TEST_PG=1 go test -count=1 -v ./application/modeling
ONTO_TEST_PG=1 go test -count=1 -v ./app/admin/service/internal/service -run "^Test(Model(EditorScope|HTTPWorkflow)|DirectoryWorkflow)$"
if [ -d /fixture ]; then
    go test -c -o /fixture/instance.test ./app/admin/service/internal/service
    cp application/modeling/schema.sql /fixture/
fi
go test ./pkg/passwordcrypto
go build -trimpath -o /work/ontocli ./cmd/ontocli
go build -o /work/admin ./app/admin/service/cmd/server
result=0
go vet ./... || result=1
go test ./pkg/scripting/api -run '^TestEventBusAPI_SubscribeAsync$' -count=100 || result=1
go test ./... || result=1
[ "$result" = 0 ] || exit "$result"
if [ -n "${RELEASE:-}" ]; then
    mkdir -p /output/app/bin /output/etc/ssl/certs /output/tmp /output/usr/share
    chmod 1777 /output/tmp
    cp /work/admin /output/app/bin/server
    cp /work/ontocli /output/app/bin/ontocli
    cp /etc/ssl/certs/ca-certificates.crt /output/etc/ssl/certs/
    if [ -d /usr/share/zoneinfo ]; then cp -R /usr/share/zoneinfo /output/usr/share/; fi
fi
