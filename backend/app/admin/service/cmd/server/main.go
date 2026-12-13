package main

import (
	"context"
	"fmt"
	"os"
	_ "time/tzdata"

	"github.com/go-kratos/kratos/v2"
	"github.com/go-kratos/kratos/v2/transport"
	"github.com/go-kratos/kratos/v2/transport/http"
	"github.com/tx7do/kratos-transport/transport/asynq"
	"github.com/tx7do/kratos-transport/transport/sse"

	conf "github.com/tx7do/kratos-bootstrap/api/gen/go/conf/v1"
	"github.com/tx7do/kratos-bootstrap/bootstrap"
	//_ "github.com/tx7do/kratos-bootstrap/config/consul"
	//_ "github.com/tx7do/kratos-bootstrap/config/etcd"
	//_ "github.com/tx7do/kratos-bootstrap/config/kubernetes"
	//_ "github.com/tx7do/kratos-bootstrap/config/nacos"
	//_ "github.com/tx7do/kratos-bootstrap/config/polaris"

	//_ "github.com/tx7do/kratos-bootstrap/logger/aliyun"
	//_ "github.com/tx7do/kratos-bootstrap/logger/fluent"
	//_ "github.com/tx7do/kratos-bootstrap/logger/logrus"
	//_ "github.com/tx7do/kratos-bootstrap/logger/tencent"
	//_ "github.com/tx7do/kratos-bootstrap/logger/zap"
	//_ "github.com/tx7do/kratos-bootstrap/logger/zerolog"

	//_ "github.com/tx7do/kratos-bootstrap/registry/consul"
	//_ "github.com/tx7do/kratos-bootstrap/registry/etcd"
	//_ "github.com/tx7do/kratos-bootstrap/registry/eureka"
	//_ "github.com/tx7do/kratos-bootstrap/registry/kubernetes"
	//_ "github.com/tx7do/kratos-bootstrap/registry/nacos"
	//_ "github.com/tx7do/kratos-bootstrap/registry/polaris"
	//_ "github.com/tx7do/kratos-bootstrap/registry/servicecomb"
	//_ "github.com/tx7do/kratos-bootstrap/registry/zookeeper"

	//_ "github.com/tx7do/kratos-bootstrap/tracer"

	appCrypto "github.com/tx7do/go-utils/crypto"
	"github.com/tx7do/go-utils/netutil"
	"go-wind-admin/pkg/constants"
	"go-wind-admin/pkg/passwordcrypto"
	"go-wind-admin/pkg/serviceid"
)

var version = "1.0.0"

// go build -ldflags "-X main.version=x.y.z"

func newApp(
	ctx *bootstrap.Context,
	hs *http.Server,
	as *asynq.Server,
	ss *sse.Server,
) *kratos.App {
	// asynq / sse 在配置缺失时返回 nil（typed-nil）。
	// kratos 的 app.Run() 会对每个 server 调 Start()/Stop()，
	// 把 typed-nil 指针当作 transport.Server 解引用会 panic。
	// 因此这里跳过未配置的服务器，使"未配置 asynq/SSE"的部署能正常启动。
	servers := []transport.Server{hs}
	if as != nil {
		servers = append(servers, as)
	}
	if ss != nil {
		servers = append(servers, ss)
	}
	return bootstrap.NewApp(ctx, servers...)
}

func runApp() error {
	if !passwordcrypto.HasDeploymentKey() {
		return fmt.Errorf("GOWIND_PASSWORD_RSA_PRIVATE_KEY must contain a deployment-specific RSA key")
	}
	key := os.Getenv("GOWIND_CRYPTO_KEY")
	if key == "" {
		return fmt.Errorf("missing GOWIND_CRYPTO_KEY")
	}
	if err := appCrypto.InitGlobalEncryptor(key, true); err != nil {
		return fmt.Errorf("initialize global encryptor: %w", err)
	}
	netutil.SetTrustedProxiesFromEnvVar("GOWIND_TRUSTED_PROXIES")

	ctx := bootstrap.NewContext(
		context.Background(),
		&conf.AppInfo{
			Project: serviceid.ProjectName,
			AppId:   serviceid.AdminService,
			Version: version,
		},
	)
	if os.Getenv("ONTOPANDA_BOOTSTRAP") != "1" {
		return bootstrap.RunApp(ctx, initApp)
	}

	// Run the same Ent migrations and seed constructors, without serving traffic.
	password := os.Getenv("ONTOPANDA_ADMIN_PASSWORD")
	if len(password) < 24 {
		return fmt.Errorf("missing administrator bootstrap secret")
	}
	constants.DefaultUserCredentials[0].Credential = &password
	return bootstrap.RunApp(ctx, func(c *bootstrap.Context) (*kratos.App, func(), error) {
		_, cleanup, err := initApp(c)
		if err != nil {
			return nil, nil, err
		}
		cleanup()
		fmt.Println("OntoPanda initialization finished")
		os.Exit(0)
		return nil, nil, nil
	})
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--stage-web" {
		if err := os.CopyFS("/site", os.DirFS("/app/web")); err != nil {
			panic(err)
		}
		return
	}
	if err := runApp(); err != nil {
		panic(err)
	}
}
