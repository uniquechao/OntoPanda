package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	pb "go-wind-admin/api/gen/go/agent/service/v1"
)

// Runs inside TestDirectoryWorkflow against its disposable Postgres database.
func checkAgentGateway(t *testing.T, db *sql.DB, admin context.Context) {
	g := AgentGateway{DB: db}
	_, err := db.Exec("CREATE TABLE IF NOT EXISTS onto_migrations(name text PRIMARY KEY)")
	require.NoError(t, err)
	require.NoError(t, g.Migrate(admin))
	require.NoError(t, g.Migrate(admin))
	call := func(path, body, tok string, status int) map[string]any {
		method := "POST"
		if body == "" {
			method = "GET"
		}
		r := httptest.NewRequest(method, gatewayRoot+path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		if tok != "" {
			r.Header.Set("Authorization", "Bearer "+tok)
		}
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		require.Equal(t, status, w.Code, path)
		var result map[string]any
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &result))
		return result
	}
	call("me", "", "", 401)
	call("auth/device", `{"client":"x","ttl":60,"scope":"admin"}`, "", 400)
	init := call("auth/device", `{"client":"test","ttl":60,"scope":"directory.users.read"}`, "", 200)
	poll := `{"deviceCode":"` + init["deviceCode"].(string) + `"}`
	inspect := &pb.ConsentRequest{Action: "inspect", Code: init["userCode"].(string)}
	info, err := g.Manage(admin, inspect)
	require.NoError(t, err)
	inspect.Action = "approve"
	inspect.GrantId = info.Grants[0].Id
	_, err = g.Manage(dirActor(2), inspect)
	require.Error(t, err)
	_, err = g.Manage(admin, inspect)
	require.NoError(t, err)
	_, err = g.Manage(admin, inspect)
	require.Error(t, err)
	tok := call("auth/token", poll, "", 200)["accessToken"].(string)
	call("auth/token", poll, "", 401)
	args := `{"ttl":60,"scope":"directory.users.read"}`
	sub := call("auth/delegate", args, tok, 200)["accessToken"].(string)
	call("auth/delegate", args, sub, 403)
	call("auth/delegate", `{"ttl":301,"scope":"directory.users.read"}`, tok, 400)
	path := "tools/directory.searchUsers/invoke"
	call(path, `{"tenant":"8"}`, sub, 400)
	call("tools/directory.delete/invoke", "{}", sub, 403)
	data := call(path, `{"limit":1}`, sub, 200)
	require.NotEmpty(t, data["nextCursor"])
	call(path, `{"cursor":"`+data["nextCursor"].(string)+`"}`, tok, 400)
	page := call(path, "{}", sub, 200)
	require.Len(t, page["items"], 4)
	for _, row := range page["items"].([]any) {
		u := row.(map[string]any)
		require.Len(t, u, 2)
		require.NotEqual(t, "2", u["id"])
	}
	_, err = db.Exec("UPDATE sys_user_roles SET end_at=now() WHERE user_id=1")
	require.NoError(t, err)
	call(path, "{}", sub, 403)
	_, err = db.Exec("UPDATE sys_user_roles SET end_at=NULL WHERE user_id=1")
	require.NoError(t, err)
	call("me", "", tok, 200)
	_, err = g.Manage(dirActor(2), &pb.ConsentRequest{Action: "revoke", GrantId: inspect.GrantId})
	require.Error(t, err)
	call("auth/revoke", "{}", tok, 200)
	call("me", "", tok, 401)
	call(path, "{}", sub, 401)
}
