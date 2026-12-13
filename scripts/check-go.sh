#!/bin/sh
set -eu
cd backend
export CGO_ENABLED=0 GOMAXPROCS=4 GOTOOLCHAIN=local
export GOPATH=/work/go GOCACHE=/work/go-build
export GOPROXY='https://goproxy.cn|https://proxy.golang.org'
go version
go test -v ./core/... ./domains/...
go test ./pkg/passwordcrypto
go build -o /work/admin ./app/admin/service/cmd/server
result=0
go vet ./... || result=1
go test ./pkg/scripting/api -run '^TestEventBusAPI_SubscribeAsync$' -count=100 || result=1
go test ./... || result=1
exit "$result"
