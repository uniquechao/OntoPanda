package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	kr "github.com/go-kratos/kratos/v2/errors"
	http "github.com/go-kratos/kratos/v2/transport/http"
	_ "github.com/lib/pq"

	authpb "go-wind-admin/api/gen/go/authentication/service/v1"
	pb "go-wind-admin/api/gen/go/modeling/service/v1"
	"go-wind-admin/application/modeling"
	"go-wind-admin/pkg/constants"
	"go-wind-admin/pkg/middleware/auth"
)

func TestModelEditorScope(t *testing.T) {
	ctx := context.Background()
	if _, err := modelEditor(ctx); kr.Code(err) != 401 {
		t.Fatal("anonymous access")
	}
	claims := &authpb.UserTokenPayload{UserId: 1}
	ctx = auth.NewContext(ctx, claims)
	if _, err := modelEditor(ctx); kr.Code(err) != 403 {
		t.Fatal("ordinary user access")
	}
	claims.Roles = []string{constants.PlatformAdminRoleCode}
	tenant := int64(9)
	claims.TenantId = &tenant
	if _, err := modelEditor(ctx); kr.Code(err) != 403 {
		t.Fatal("tenant access")
	}
	claims.TenantId = nil
	if _, err := modelEditor(ctx); err != nil {
		t.Fatal(err)
	}
}

// Runs after TestPostgresVersionLifecycle, using the same disposable database.
// No test credentials or test routes are installed in the deployed application.
func TestModelHTTPWorkflow(t *testing.T) {
	if os.Getenv("ONTO_TEST_PG") != "1" {
		t.Skip("requires isolated PostgreSQL sidecar")
	}
	db, err := sql.Open("postgres", "postgres://postgres@127.0.0.1:5432/ontopanda_test?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	server := http.NewServer()
	pb.RegisterModelingServiceHTTPServer(server, ModelingService{Store: modeling.Store{DB: db}})
	name := "reviewer"
	ctx := auth.NewContext(context.Background(), &authpb.UserTokenPayload{
		UserId: 7, Username: &name, Roles: []string{constants.PlatformAdminRoleCode},
	})
	call := func(path, body string, status int) *pb.ModelSnapshot {
		t.Helper()
		method := "POST"
		if body == "" {
			method = "GET"
		}
		req := httptest.NewRequestWithContext(ctx, method, "/admin/v1/modeling/"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		resp := httptest.NewRecorder()
		server.ServeHTTP(resp, req)
		if resp.Code != status {
			t.Fatalf("%s status %d: %s", path, resp.Code, resp.Body.String())
		}
		out := new(pb.ModelSnapshot)
		if status == 200 {
			if err := json.Unmarshal(resp.Body.Bytes(), out); err != nil {
				t.Fatal(err)
			}
		}
		return out
	}
	body := `{"id":"Meetings","title":"会议","types":[{"key":"Meeting","name":"会议"},
		{"key":"Task","name":"任务","fields":[{"key":"due","kind":"date","optional":true}]}],
		"links":[{"key":"creates","name":"产生","source":"Meeting","target":"Task"}]}`
	call("draft", "{}", 400)
	saved := call("draft", body, 200)
	if saved.GetInfo().GetRevision() != 1 {
		t.Fatal("missing revision")
	}
	call("draft", body, 409)
	call("publish", `{"id":"Meetings","revision":1,"note":"初版"}`, 200)
	archived := call("snapshot?id=Meetings&version=1", "", 200)
	if len(archived.History) != 1 || archived.History[0].Author != name ||
		!strings.Contains(archived.Document, `"status":"published"`) || !strings.Contains(archived.Document, `"due":"date?"`) {
		t.Fatal("incorrect published document or author")
	}
}
