package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"database/sql"
	"encoding/pem"
	"fmt"
	"github.com/xuri/excelize/v2"
	"os"
	"testing"

	"entgo.io/ent/dialect"
	entsql "entgo.io/ent/dialect/sql"
	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
	crud "github.com/tx7do/go-crud/entgo"
	"github.com/tx7do/go-utils/password"
	"github.com/tx7do/go-utils/trans"
	"github.com/tx7do/kratos-bootstrap/bootstrap"
	logger "github.com/tx7do/kratos-bootstrap/logger"

	authpb "go-wind-admin/api/gen/go/authentication/service/v1"
	pb "go-wind-admin/api/gen/go/directory/service/v1"
	"go-wind-admin/app/admin/service/internal/data"
	"go-wind-admin/app/admin/service/internal/data/ent"
	"go-wind-admin/app/admin/service/internal/data/enttest"
	"go-wind-admin/pkg/middleware/auth"
	"go-wind-admin/pkg/passwordcrypto"
)

func dirActor(uid int64, roles ...string) context.Context {
	return auth.NewContext(enttest.NewSystemContext(context.Background()), &authpb.UserTokenPayload{UserId: uid, IsPlatformAdmin: trans.Ptr(uid == 1), Roles: roles, TenantId: trans.Ptr(int64(0))})
}
func directoryFixture(t *testing.T, db *sql.DB) DirectoryService {
	ctx := dirActor(1, "platform:admin")
	drv := entsql.OpenDB(dialect.Postgres, db)
	client := ent.NewClient(ent.Driver(drv))
	require.NoError(t, client.Schema.Create(ctx))
	ec := crud.NewEntClient[*ent.Client](client, drv)
	b := bootstrap.NewContextWithParam(ctx, nil, nil, logger.NopLogger())
	repo := data.NewUserRepo(b, ec, data.NewUserRoleRepo(b, ec), data.NewUserOrgUnitRepo(b, ec), data.NewUserPositionRepo(b, ec), nil)
	us := newUserServiceForTest(t).svc
	us.userRepo = repo
	us.tenantRepo = data.NewTenantRepoForTest(ec)
	us.roleRepo = data.NewRoleRepoForTest(ec)
	us.orgUnitRepo = data.NewOrgUnitRepoForTest(ec)
	cache := redis.NewClient(&redis.Options{Addr: miniredis.RunT(t).Addr()})
	t.Cleanup(func() { cache.Close() })
	us.userCredentialRepo = data.NewUserCredentialRepoForTest(ec, password.NewBCryptCrypto(), data.NewConfigRepoForTest(ec, cache))
	roles := newRoleServiceForTest(t)
	roles.roleRepo = us.roleRepo
	roles.tenantRepo = us.tenantRepo
	roles.permissionRepo = data.NewPermissionRepoForTest(ec)
	perms, _ := newPermissionServiceForTest(t)
	perms.permissionRepo = roles.permissionRepo
	perms.permissionGroupRepo = data.NewPermissionGroupRepoForTest(ec)
	perms.apiRepo = data.NewApiRepoForTest(ec)
	perms.roleRepo = us.roleRepo
	perms.menuRepo = data.NewMenuRepoForTest(ec)
	svc := DirectoryService{DB: db, Users: us, Units: NewOrgUnitService(b, us.orgUnitRepo, repo), Roles: roles, Permissions: perms, Menus: &MenuService{log: us.log, menuRepo: perms.menuRepo}}
	require.NoError(t, svc.Migrate(ctx))
	_, err := db.Exec(`INSERT INTO sys_users(username,realname,status,tenant_id,created_at) values ('admin','Admin','NORMAL',0,now()),('outside','Outside','NORMAL',8,now());
 INSERT INTO sys_roles(code,name,type,status,is_protected,tenant_id,created_at) values ('platform:admin','Admin','SYSTEM','ON',true,0,now());
 INSERT INTO sys_user_roles(tenant_id,user_id,role_id,status,is_primary,created_at) values(0,1,1,'ACTIVE',true,now());
 INSERT INTO sys_permission_groups(name,status,created_at) values('Directory','ON',now());`)
	require.NoError(t, err)
	return svc
}

func TestDirectoryWorkflow(t *testing.T) {
	if os.Getenv("ONTO_TEST_PG") != "1" {
		t.Skip("requires isolated Postgres pod")
	}
	db, err := sql.Open("postgres", "postgres://postgres@127.0.0.1:5432/ontopanda_test?sslmode=disable")
	require.NoError(t, err)
	defer db.Close()
	svc := directoryFixture(t, db)
	admin := dirActor(1, "platform:admin")
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	require.NoError(t, err)
	der, err := x509.MarshalPKCS8PrivateKey(key)
	require.NoError(t, err)
	t.Cleanup(passwordcrypto.ReloadFromEnv)
	t.Setenv(passwordcrypto.EnvPrivateKey, string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})))
	passwordcrypto.ReloadFromEnv()
	secret, err := passwordcrypto.EncryptPasswordEnvelope("Only-in-pod.18!")
	require.NoError(t, err)
	idx := 0
	change := func(k, action string, x *entry) string {
		idx++
		t.Log(k, action, x.Code)
		cmd := &pb.DirectoryCommand{Action: action, Item: x, Resource: k, RequestId: fmt.Sprintf("fixture-%012d", idx), Preview: true}
		if k == "users" && (action == "create" || action == "reset") {
			cmd.Password = secret
		}
		preview, e := svc.Change(admin, cmd)
		require.NoError(t, e)
		cmd.Expected = preview.Revision
		cmd.Preview = false
		done, e := svc.Change(admin, cmd)
		require.NoError(t, e)
		require.NotEmpty(t, done.Id)
		replay, e := svc.Change(admin, cmd)
		require.NoError(t, e)
		require.Equal(t, done.Id, replay.Id)
		return done.Id
	}
	read := func(k, id string) *entry {
		res, e := svc.Search(admin, &pb.DirectoryQuery{Resource: k, Id: id})
		require.NoError(t, e)
		return res.Items[0]
	}
	deny := func(actor context.Context, kind, action string, x *entry) {
		_, e := svc.Change(actor, &pb.DirectoryCommand{Resource: kind, Action: action, Item: x, Preview: true, RequestId: "denied-action-001"})
		require.Error(t, e, "%s %s", kind, action)
	}
	for _, tt := range []struct{resource, code, kind string}{
		{"org-units","fixture.unit","TEAM"}, {"menus","fixture.menu","CATALOG"},
		{"permissions","fixture.permission",""}, {"roles","fixture.role",""},
	} {
		x:=&entry{Code:tt.code, Name:"临时记录",Kind:tt.kind}
		if tt.resource=="permissions" { x.Parent="1" }
		if tt.resource=="roles" { x.Scope="SELF" }
		key:=change(tt.resource,"create",x)
		update:=read(tt.resource,key)
		update.Name="改名记录"
		change(tt.resource,"update",update)
		require.Equal(t,"改名记录",read(tt.resource,key).Name)
		change(tt.resource,"status",read(tt.resource,key))
		change(tt.resource,"delete",read(tt.resource,key))
		_,e:=svc.Search(admin,&pb.DirectoryQuery{Resource:tt.resource,Id:key})
		require.Error(t,e)
	}
	deny(admin, "users", "status", read("users", "1"))
	deny(admin, "roles", "update", read("roles", "1"))
	deny(admin, "roles", "create", &entry{Code: "platform:admin", Name: "blocked"})
	_, err = svc.Search(admin, &pb.DirectoryQuery{Resource: "users", Id: "2"})
	require.Error(t, err)
	_, err = svc.Search(admin, &pb.DirectoryQuery{Resource: "users", Tenant: "8"})
	require.Error(t, err)
	root := change("org-units", "create", &entry{Code: "RD", Name: "研发部", Kind: "DEPARTMENT"})
	child := change("org-units", "create", &entry{Code: "RDTeam", Name: "产品组", Kind: "TEAM", Parent: root})
	v := read("org-units", root)
	v.Parent = child
	deny(admin, "org-units", "update", v)
	deny(admin, "org-units", "status", v)
	m := change("menus", "create", &entry{Name: "模型", Code: "testModel", Kind: "MENU", Path: "/ontology/model"})
	p := change("permissions", "create", &entry{Name: "用户查询", Code: "directory:users:read", Parent: "1", Menus: []string{m}})
	edit := change("permissions", "create", &entry{Name: "资料维护", Code: "directory:users:edit", Parent: "1"})
	all := change("roles", "create", &entry{Name: "全部查看", Code: "reader", Scope: "ALL", Permissions: []string{p}})
	team := change("roles", "create", &entry{Name: "组内维护", Code: "editor", Scope: "UNIT_ONLY", Permissions: []string{edit}})
	deny(admin, "users", "create", &entry{Code: "illegal", Name: "越权", Units: []string{root}, Roles: []string{"1"}})
	user := func(code, unit string, roles ...string) string {
		return change("users", "create", &entry{Code: code, Name: code, Roles: roles, Units: []string{unit}})
	}
	uid := user("member.edit", root, all, team)
	same := user("member.same", root, all)
	other := user("member.other", child, all)
	checkAgentGateway(t, db, admin)
	move := read("users",same)
	move.Units=[]string{child}
	change("users","update",move)
	require.Equal(t,[]string{child},read("users",same).Units)
	move=read("users",same)
	move.Units=[]string{root}
	change("users","update",move)
	actor := dirActor(number(uid), "reader", "editor")
	res, err := svc.Search(actor, &pb.DirectoryQuery{Resource: "users"})
	require.NoError(t, err)
	require.Equal(t, int32(4), res.Total)
	for _, x := range res.Items {
		require.Empty(t, x.Roles)
		require.Empty(t, x.Units)
		require.Empty(t, x.Mobile)
	}
	for _, k := range []string{"roles", "permissions", "org-units", "menus"} {
		_, err = svc.Search(actor, &pb.DirectoryQuery{Resource: k})
		require.Error(t, err)
	}
	deny(actor, "users", "update", read("users", same))
	deny(actor, "users", "profile", &entry{Id: other, Name: "cross", Revision: read("users", other).Revision})
	deny(actor, "users", "profile", &entry{Id: same, Name: "inject", Revision: read("users", same).Revision, Roles: []string{"1"}})
	cmd := &pb.DirectoryCommand{Resource: "users", Action: "profile", RequestId: "test-members-edit", Preview: true, Item: &entry{Id: same, Name: "新姓名", Revision: read("users", same).Revision}}
	prev, err := svc.Change(actor, cmd)
	require.NoError(t, err)
	cmd.Preview = false
	cmd.Expected = prev.Revision
	_, err = svc.Change(actor, cmd)
	require.NoError(t, err)
	updated := read("users", same)
	require.Equal(t, "新姓名", updated.Name)
	require.Equal(t, []string{all}, updated.Roles)
	stale := read("roles", team)
	r := read("roles", team)
	r.Name = "编辑员"
	change("roles", "update", r)
	deny(admin, "roles", "update", stale)
	change("roles", "status", read("roles", team))
	deny(actor, "users", "profile", &entry{Id: same, Name: "revoked", Revision: read("users", same).Revision})
	change("users", "reset", updated)
	change("users", "status", read("users", same))
	_, err = svc.Search(dirActor(number(same), "reader"), &pb.DirectoryQuery{Resource: "users"})
	require.Error(t, err)
	change("users", "delete", read("users", same))
	_, err = db.Exec(`insert into sys_users(username,realname,status,tenant_id,created_at) select 'member'||i,'测试'||i,'NORMAL',0,now() from generate_series(1,135)i`)
	require.NoError(t, err)
	res, err = svc.Search(admin, &pb.DirectoryQuery{Resource: "users", Search: "member126"})
	require.NoError(t, err)
	require.Equal(t, int32(1), res.Total)

	q := &pb.DirectoryQuery{Resource: "users", Search: "member126"}
	_, err = svc.Workbook(actor, &pb.WorkbookRequest{Query: q, Action: "export"})
	require.Error(t, err)
	out, err := svc.Workbook(admin, &pb.WorkbookRequest{Query: q, Action: "export"})
	require.NoError(t, err)
	require.Equal(t, int32(1), out.Total)
	template, err := svc.Workbook(admin, &pb.WorkbookRequest{Query: q, Action: "template"})
	require.NoError(t, err)
	f, err := excelize.OpenReader(bytes.NewReader(template.File))
	require.NoError(t, err)
	defer f.Close()
	for i, line := range [][]string{{"newaccount", "新人", "RD", "reader"}, {"newaccount", "重复", "RD", "reader"}, {"invalid", "受保护", "RD", "platform:admin"}} {
		require.NoError(t, f.SetSheetRow("Sheet1", fmt.Sprintf("A%d", i+2), &line))
	}
	buf, err := f.WriteToBuffer()
	require.NoError(t, err)
	pre, err := svc.Workbook(admin, &pb.WorkbookRequest{Query: q, Action: "import", File: buf.Bytes()})
	require.NoError(t, err)
	require.Len(t, pre.Rows, 3)
	require.Empty(t, pre.Rows[0].Reasons)
	require.NotEmpty(t, pre.Rows[1].Reasons)
	require.NotEmpty(t, pre.Rows[2].Reasons)
	audit := &pb.DirectoryQuery{Resource: "audit", Filter: "users", Status: "export", Size: 20}
	_, err = svc.Search(actor, audit)
	require.Error(t, err)
	page, err := svc.Search(admin, audit)
	require.NoError(t, err)
	require.Equal(t, int32(1), page.Total)
}
