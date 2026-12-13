package service

import (
	"database/sql"
	"net/http"
	"os"
	"testing"
	"time"

	transport "github.com/go-kratos/kratos/v2/transport/http"

	dir "go-wind-admin/api/gen/go/directory/service/v1"
	"go-wind-admin/app/admin/service/internal/data/enttest"
	authpb "go-wind-admin/api/gen/go/authentication/service/v1"
	pb "go-wind-admin/api/gen/go/modeling/service/v1"
	"go-wind-admin/application/modeling"
	"go-wind-admin/pkg/constants"
	"go-wind-admin/pkg/middleware/auth"
)

// Only the candidate browser Job runs this test binary against its Pod-local database.
func TestInstanceBrowserServer(t *testing.T) {
	if os.Getenv("ONTO_BROWSER_TEST") != "1" {
		t.Skip("browser fixture")
	}
	db, err := sql.Open("postgres", "postgres://postgres@127.0.0.1:5432/ontopanda_test?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	api := transport.NewServer()
	dir.RegisterDirectoryServiceHTTPServer(api, directoryFixture(t,db))
	pb.RegisterModelingServiceHTTPServer(api, ModelingService{Store: modeling.Store{DB: db}})
	name := "fixture"
	admin := &authpb.UserTokenPayload{UserId: 1, Username: &name, Roles: []string{constants.PlatformAdminRoleCode}}
	actualAdmin := true
	admin.IsPlatformAdmin = &actualAdmin
	srv := http.Server{
		Addr:              "127.0.0.1:18512",
		ReadHeaderTimeout: 5 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			api.ServeHTTP(w, r.WithContext(auth.NewContext(enttest.NewSystemContext(r.Context()), admin)))
		}),
	}
	defer srv.Close()
	exit := make(chan error, 1)
	go func() { exit <- srv.ListenAndServe() }()
	for {
		select {
		case err := <-exit:
			t.Fatal(err)
		case <-time.After(time.Second):
			if _, err := os.Stat("/signal/done"); err == nil {
				return
			}
		}
	}
}
