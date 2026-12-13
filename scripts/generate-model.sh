#!/bin/sh
set -eu
export GOPATH=/cache/go GOCACHE=/cache/build GOBIN=/work/bin GOMAXPROCS=4 CGO_ENABLED=0
export GOPROXY='https://goproxy.cn|https://proxy.golang.org'
export PATH=$GOBIN:$PATH
cd /work/backend
go mod download github.com/go-kratos/kratos/v2
go install google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.12
go install github.com/go-kratos/kratos/cmd/protoc-gen-go-http/v2@v2.0.0-20260404020628-f149714c1d54
go install github.com/tx7do/go-wind-toolkit/protoc-gen-typescript-http@v0.2.0
for tool in protoc-gen-go protoc-gen-go-http protoc-gen-typescript-http; do go version -m "/work/bin/$tool" |head -4; done
mkdir -p /work/schema/google/api
cp -R api/protos/modeling /work/schema/
cp "$GOPATH"/pkg/mod/github.com/go-kratos/kratos/v2@v2.9.2/third_party/google/api/*.proto /work/schema/google/api/
cd /work/schema
/work/buf generate . --path modeling --template /work/backend/api/buf.modeling.gen.yaml
find /output -type f
