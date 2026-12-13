package service

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strconv"
	"strings"

	kr "github.com/go-kratos/kratos/v2/errors"
	pb "go-wind-admin/api/gen/go/directory/service/v1"
	"go-wind-admin/pkg/constants"
	"go-wind-admin/pkg/middleware/auth"
)

type DirectoryService struct {
	DB          *sql.DB
	Users       *UserService
	Units       *OrgUnitService
	Roles       *RoleService
	Menus       *MenuService
	Permissions *PermissionService
}

func (s DirectoryService) Migrate(ctx context.Context) error {
	_, err := s.DB.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS onto_directory_history (
 tenant bigint NOT NULL, actor bigint NOT NULL, request_id text NOT NULL, resource text NOT NULL,
 target text NOT NULL, action text NOT NULL, summary text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant,actor,request_id))`)
	return err
}

type entry = pb.DirectoryItem
type catalog map[string]map[string]*entry
type directoryAccess struct {
	actor, tenant   int64
	admin, platform bool
	scopes          map[string][]*entry
	me              *entry
}

func did(n int64) string        { return strconv.FormatInt(n, 10) }
func number(id string) int64    { v, _ := strconv.ParseInt(id, 10, 64); return v }
func digest(x any) string       { b, _ := json.Marshal(x); return fmt.Sprintf("%x", sha256.Sum256(b)) }
func denied() error             { return kr.Forbidden("DIRECTORY_DENIED", "当前账号没有此操作权限") }
func invalid(msg string) error  { return kr.BadRequest("DIRECTORY_INVALID", msg) }
func conflict(msg string) error { return kr.Conflict("DIRECTORY_CONFLICT", msg) }
func missing() error {
	return kr.NotFound("DIRECTORY_MISSING", "记录不存在或不在可见范围内")
}

// All projections use GoWind's existing tables. No password, credential or token columns.
var projections = map[string]string{
	"users": `SELECT jsonb_build_object('id',id::text,'code',username,'name',coalesce(nullif(realname,''),nickname,username),'status',status,
 'email',email,'mobile',mobile,'description',description,'updated',coalesce(updated_at,created_at),
 'units',array(select org_unit_id::text from sys_user_org_units where user_id=u.id and tenant_id=$1 and deleted_at is null and status='ACTIVE' and (start_at is null or start_at<=now()) and (end_at is null or end_at>now()) order by is_primary desc,id),
 'roles',array(select role_id::text from sys_user_roles where user_id=u.id and tenant_id=$1 and deleted_at is null and status='ACTIVE' and (start_at is null or start_at<=now()) and (end_at is null or end_at>now()) order by is_primary desc,id))
 FROM sys_users u WHERE tenant_id=$1 and deleted_at is null`,
	"org-units": `SELECT jsonb_build_object('id',id::text,'code',code,'name',name,'kind',type,'status',status,'rank',sort_order,
 'description',description,'parent',nullif(parent_id,0)::text,'path',path,'leader',nullif(leader_id,0)::text,'updated',coalesce(updated_at,created_at),
 'locked',exists(select 1 from sys_positions where org_unit_id=o.id and deleted_at is null))
 FROM sys_org_units o WHERE tenant_id=$1 and deleted_at is null`,
	"roles": `SELECT jsonb_build_object('id',id::text,'name',name,'code',code,'kind',type,'status',status,'rank',sort_order,
 'scope',data_scope,'locked',is_protected,'description',description,'parent',nullif(parent_id,0)::text,'updated',coalesce(updated_at,created_at),
 'units',array(select org_unit_id::text from sys_role_org_units where role_id=r.id and tenant_id=$1 and deleted_at is null order by id),
 'permissions',array(select permission_id::text from sys_role_permissions where role_id=r.id and tenant_id=$1 and status='ON' and effect='ALLOW' and deleted_at is null order by id))
 FROM sys_roles r WHERE tenant_id=$1 and deleted_at is null`,
	"permissions": `SELECT jsonb_build_object('id',id::text,'name',name,'code',code,'status',status,'parent',group_id::text,'description',description,'updated',coalesce(updated_at,created_at),
 'members',(select count(*) from sys_role_permissions where permission_id=p.id and deleted_at is null),
 'menus',array(select full_path from sys_permission_menus where permission_id=p.id and deleted_at is null order by id),
 'apis',array(select a.id::text from sys_permission_apis b join sys_apis a using(path,method) where b.permission_id=p.id and b.deleted_at is null and a.deleted_at is null order by a.id))
 FROM sys_permissions p WHERE deleted_at is null`,
	"groups": `SELECT jsonb_build_object('id',id::text,'name',name,'parent',nullif(parent_id,0)::text,'status',status,'rank',sort_order) FROM sys_permission_groups WHERE deleted_at is null`,
	"apis":   `SELECT jsonb_build_object('id',id::text,'name',concat(method,' ',path),'code',operation,'status',status) FROM sys_apis WHERE deleted_at is null`,
	"menus": `SELECT jsonb_build_object('id',id::text,'code',name,'name',coalesce(meta->>'title',name),'kind',type,'path',path,'status',status,'parent',nullif(parent_id,0)::text,
 'rank',(meta->>'order')::int,'icon',meta->>'icon','hidden',(meta->>'hideInMenu')::bool,'description',remark,'updated',coalesce(updated_at,created_at),
 'locked',created_by is null or created_by=0) FROM sys_menus WHERE deleted_at is null`,
}

func (c catalog) read(ctx context.Context, tx *sql.Tx, kind string, t int64) error {
	q := projections[kind]
	var args []any
	if strings.Contains(q, "$1") {
		args = append(args, t)
	}
	rows, err := tx.QueryContext(ctx, q, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	c[kind] = map[string]*entry{}
	for rows.Next() {
		var b []byte
		if err = rows.Scan(&b); err != nil {
			return err
		}
		x := new(entry)
		if err = json.Unmarshal(b, x); err != nil {
			return err
		}
		c[kind][x.Id] = x
	}
	return rows.Err()
}
func under(tree map[string]*entry, id, parent string) bool {
	if parent == "" {
		return true
	}
	for i := 0; i <= len(tree) && tree[id] != nil; i++ {
		if id == parent {
			return true
		}
		id = tree[id].Parent
	}
	return false
}

func (a directoryAccess) allows(c catalog, u *entry, action string) bool {
	if a.admin {
		return true
	}
	for _, r := range a.scopes[action] {
		switch r.Scope {
		case "ALL":
			return true
		case "SELF":
			if u.Id == a.me.Id {
				return true
			}
		case "SELECTED_UNITS":
			if len(u.Units) > 0 && slices.Contains(r.Units, u.Units[0]) {
				return true
			}
		case "UNIT_ONLY", "UNIT_AND_CHILD":
			if len(u.Units) > 0 && len(a.me.Units) > 0 && (u.Units[0] == a.me.Units[0] || r.Scope == "UNIT_AND_CHILD" && under(c["org-units"], u.Units[0], a.me.Units[0])) {
				return true
			}
		}
	}
	return false
}

func directoryContext(ctx context.Context, tx *sql.Tx, resource, tenant string) (catalog, directoryAccess, error) {
	a := directoryAccess{scopes: map[string][]*entry{}}
	op, err := auth.FromContext(ctx)
	if err != nil || op.GetUserId() <= 0 {
		return nil, a, kr.Unauthorized("UNAUTHORIZED", "请重新登录")
	}
	a.actor, a.tenant = op.GetUserId(), op.GetTenantId()
	if tenant != "" && tenant != did(a.tenant) {
		return nil, a, denied()
	}
	if !slices.Contains([]string{"users", "roles", "org-units", "menus", "permissions", "access", "audit"}, resource) {
		return nil, a, denied()
	}
	c := catalog{}
	for _, k := range []string{"roles", "users", "org-units", "permissions"} {
		if err = c.read(ctx, tx, k, a.tenant); err != nil {
			return nil, a, err
		}
	}
	a.me = c["users"][did(a.actor)]
	if a.me == nil || a.me.Status != "NORMAL" {
		return nil, a, denied()
	}
	for _, id := range a.me.Roles {
		r := c["roles"][id]
		if r == nil || r.Status != "ON" || !slices.Contains(op.GetRoles(), r.Code) {
			continue
		}
		if a.tenant == 0 && r.Code == constants.PlatformAdminRoleCode {
			a.platform = true
			a.admin = true
		}
		if a.tenant > 0 && r.Code == constants.TenantAdminRoleCode {
			a.admin = true
		}
		for _, pid := range r.Permissions {
			p := c["permissions"][pid]
			if p == nil || p.Status != "ON" {
				continue
			}
			if p.Code == "directory:users:read" || p.Code == "directory:users:edit" {
				a.scopes["read"] = append(a.scopes["read"], r)
			}
			if p.Code == "directory:users:edit" {
				a.scopes["edit"] = append(a.scopes["edit"], r)
			}
		}
	}
	if resource != "access" && (!a.admin && (resource != "users" || len(a.scopes["read"]) == 0) || !a.platform && (resource == "menus" || resource == "permissions")) {
		return nil, a, denied()
	}
	if resource == "access" {
		if err = c.read(ctx, tx, "menus", a.tenant); err != nil {
			return nil, a, err
		}
	}
	if a.platform && (resource == "permissions" || resource == "menus") {
		for _, k := range []string{"menus", "groups", "apis"} {
			if err = c.read(ctx, tx, k, a.tenant); err != nil {
				return nil, a, err
			}
		}
	}
	c.enrich(a)
	return c, a, nil
}

func (c catalog) enrich(a directoryAccess) {
	paths := map[string]string{}
	for _, m := range c["menus"] {
		path := m.Path
		for p, i := c["menus"][m.Parent], 0; p != nil && i < len(c["menus"]) && !strings.HasPrefix(path, "/"); p, i = c["menus"][p.Parent], i+1 {
			path = strings.TrimRight(p.Path, "/") + "/" + path
		}
		paths[path] = m.Id
	}
	for _, p := range c["permissions"] {
		p.Locked = constants.IsReservedPermissionCode(p.Code) && p.Code != constants.SystemAccessBackendPermissionCode
		for i, path := range p.Menus {
			p.Menus[i] = paths[path]
			if m := c["menus"][paths[path]]; m != nil {
				m.Members++
			}
		}
	}
	for _, r := range c["roles"] {
		r.Locked = r.Locked || constants.IsReservedRoleCode(r.Code) || r.Kind == "TEMPLATE"
		for _, pid := range r.Permissions {
			if p := c["permissions"][pid]; p != nil {
				if p.Status == "ON" && r.Status == "ON" {
					r.Grants = append(r.Grants, p.Code)
				}
			}
		}
		for _, oid := range r.Units {
			if o := c["org-units"][oid]; o != nil {
				o.Reasons = append(o.Reasons, "角色范围 · "+r.Name)
			}
		}
	}
	for _, o := range c["org-units"] {
		if o.Locked {
			o.Reasons = append(o.Reasons, "关联岗位")
			o.Locked = false
		}
		if u := c["users"][o.Leader]; u != nil {
			u.Reasons = append(u.Reasons, "负责组织 · "+o.Name)
		}
	}
	for _, u := range c["users"] {
		u.Locked = u.Id == did(a.actor)
		for _, rid := range u.Roles {
			r := c["roles"][rid]
			if r == nil {
				u.Locked = true
				continue
			}
			r.Members++
			u.Locked = u.Locked || r.Locked
			if u.Status == "NORMAL" {
				for _, code := range r.Grants {
					u.Grants = append(u.Grants, code+" · "+r.Name+" · "+r.Scope)
				}
			}
		}
		for _, oid := range u.Units {
			if o := c["org-units"][oid]; o != nil {
				o.Members++
			}
		}
	}
	for _, rows := range c {
		for _, x := range rows {
			slices.Sort(x.Reasons)
			slices.Sort(x.Grants)
			x.Revision = digest(x)
		}
	}
}

func ordered(rows map[string]*entry) []*entry {
	out := make([]*entry, 0, len(rows))
	for _, x := range rows {
		out = append(out, x)
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		return a.Rank < b.Rank || a.Rank == b.Rank && number(a.Id) < number(b.Id)
	})
	return out
}

func (s DirectoryService) Search(ctx context.Context, q *pb.DirectoryQuery) (*pb.DirectoryPage, error) {
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	c, a, err := directoryContext(ctx, tx, q.Resource, q.Tenant)
	if err != nil {
		return nil, err
	}
	if q.Resource == "audit" {
		return directoryAudit(ctx, tx, a, q)
	}
	out := &pb.DirectoryPage{Tenant: did(a.tenant)}
	if q.Resource == "access" {
		if a.admin {
			out.Actions = []string{"users", "org-units", "roles"}
		} else if len(a.scopes["read"]) > 0 {
			out.Actions = []string{"users"}
		}
		if a.platform {
			out.Actions = append(out.Actions, "permissions", "menus")
		}
		for _, m := range ordered(c["menus"]) {
			if m.Locked || m.Kind != "MENU" || (!a.platform && m.Path != "/ontology/model") {
				continue
			}
			state, hidden := m.Status, m.Hidden
			for parent, i := c["menus"][m.Parent], 0; parent != nil && i < len(c["menus"]); parent, i = c["menus"][parent.Parent], i+1 {
				hidden = hidden || parent.Hidden
				if parent.Status != "ON" {
					state = "OFF"
				}
			}
			if !a.platform && m.Members > 0 {
				allowed := false
				for _, rid := range a.me.Roles {
					r := c["roles"][rid]
					if r == nil || r.Status != "ON" {
						continue
					}
					for _, pid := range r.Permissions {
						p := c["permissions"][pid]
						if p != nil && p.Status == "ON" && slices.Contains(p.Menus, m.Id) {
							allowed = true
						}
					}
				}
				if !allowed {
					state = "OFF"
				}
			}
			out.Items = append(out.Items, &entry{Kind: m.Kind, Name: m.Name, Path: m.Path, Hidden: hidden, Rank: m.Rank, Icon: m.Icon, Status: state})
		}
		return out, nil
	}
	if a.admin {
		out.Actions = []string{"create", "update", "delete", "status", "reset"}
		for _, k := range map[string][]string{"users": {"org-units", "roles"}, "org-units": {"org-units", "users"}, "roles": {"permissions", "org-units", "users"}, "menus": {"menus"}, "permissions": {"groups", "menus", "apis", "roles"}}[q.Resource] {
			for _, x := range ordered(c[k]) {
				if k == "permissions" && x.Locked && !a.platform {
					continue
				}
				out.Options = append(out.Options, &entry{Id: x.Id, Kind: k, Name: x.Name, Code: x.Code, Parent: x.Parent, Status: x.Status, Locked: x.Locked, Roles: x.Roles, Units: x.Units, Permissions: x.Permissions, Members: x.Members, Scope: x.Kind})
			}
		}
	} else if len(a.scopes["edit"]) > 0 {
		out.Actions = []string{"profile"}
	}
	rows := ordered(c[q.Resource])
	if q.Sort == "name" {
		sort.SliceStable(rows, func(i, j int) bool { return rows[i].Name < rows[j].Name })
	}
	for _, x := range rows {
		if q.Id != "" && q.Id != x.Id {
			continue
		}
		if !a.admin {
			if !a.allows(c, x, "read") {
				continue
			}
			x = &entry{Id: x.Id, Name: x.Name, Code: x.Code, Status: x.Status, Revision: x.Revision, Locked: x.Locked || !a.allows(c, x, "edit")}
		}
		if !matches(c, q, x) {
			continue
		}
		out.Total++
		size := max(1, min(100, int(q.Size)))
		if q.Size == 0 {
			size = 20
		}
		offset := max(0, int(q.Page)-1) * size
		if q.Resource == "menus" || int(out.Total) > offset && len(out.Items) < size {
			out.Items = append(out.Items, x)
		}
	}
	if q.Id != "" {
		if out.Total == 0 {
			return nil, missing()
		}
		if a.admin {
			h, err := tx.QueryContext(ctx, `select created_at::text,actor::text,action,summary from onto_directory_history where tenant=$1 and resource=$2 and target=$3 order by created_at desc limit 30`, a.tenant, q.Resource, q.Id)
			if err != nil {
				return nil, err
			}
			defer h.Close()
			for h.Next() {
				x := new(pb.History)
				if err = h.Scan(&x.Time, &x.Actor, &x.Action, &x.Summary); err != nil {
					return nil, err
				}
				out.History = append(out.History, x)
			}
			if err = h.Err(); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

func matches(c catalog, q *pb.DirectoryQuery, x *entry) bool {
	if q.Id == "" {
		if q.Status != "" && q.Status != x.Status || !strings.Contains(strings.ToLower(x.Name+" "+x.Code+" "+x.Path+" "+x.Email+" "+x.Mobile), strings.ToLower(strings.TrimSpace(q.Search))) {
			return false
		}
		if q.Resource == "users" {
			if q.Filter != "" && !slices.Contains(x.Roles, q.Filter) {
				return false
			}
			if q.Parent != "" && !slices.ContainsFunc(x.Units, func(id string) bool { return id == q.Parent || q.Descendants && under(c["org-units"], id, q.Parent) }) {
				return false
			}
		} else if q.Parent != "" && x.Parent != q.Parent && !(q.Resource == "permissions" && q.Descendants && under(c["groups"], x.Parent, q.Parent)) {
			return false
		}
		if q.Filter != "" && q.Resource != "users" && x.Kind != q.Filter && x.Scope != q.Filter {
			return false
		}
	}
	return true
}

// Register these operations once, keeping later administrator revocations intact.
// Backend access admits the RPC, directoryContext then checks the actual action and row.
func (s DirectoryService) RegisterAPIs(ctx context.Context) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Both handlers derive the account exclusively from the authenticated context.
	if _, err = tx.ExecContext(ctx, `WITH first_run AS (
		INSERT INTO onto_migrations(name) VALUES ('directory-self-v1') ON CONFLICT DO NOTHING RETURNING name)
		INSERT INTO sys_permission_apis(permission_id,method,path,created_at)
		SELECT p.id, a.method, a.path, now() FROM sys_permissions p CROSS JOIN sys_apis a CROSS JOIN first_run
		WHERE p.code='sys:access_backend' AND p.deleted_at IS NULL AND a.deleted_at IS NULL
		AND ((a.method='GET' AND a.path='/admin/v1/me') OR (a.method='POST' AND a.path='/admin/v1/logout'))
		ON CONFLICT DO NOTHING`); err != nil {
		return err
	}
	r, err := tx.ExecContext(ctx, "INSERT INTO onto_migrations(name) VALUES ('directory-v1') ON CONFLICT DO NOTHING")
	if err != nil {
		return err
	}
	n, err := r.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return tx.Commit()
	}
	var permission int64
	if err = tx.QueryRowContext(ctx, "SELECT id FROM sys_permissions WHERE code='sys:access_backend' AND deleted_at IS NULL").Scan(&permission); err != nil {
		return err
	}
	for _, op := range [][3]string{
		{"GET", "/admin/v1/directory", pb.OperationDirectoryServiceSearch},
		{"POST", "/admin/v1/directory/change", pb.OperationDirectoryServiceChange},
		{"POST", "/admin/v1/directory/workbook", pb.OperationDirectoryServiceWorkbook},
	} {
		if _, err = tx.ExecContext(ctx, `INSERT INTO sys_apis(method,path,operation,module,business_module,status,scope,created_at)
   VALUES($1,$2,$3,'DirectoryService','SYSTEM','ON','ADMIN',now()) ON CONFLICT DO NOTHING`, op[0], op[1], op[2]); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO sys_permission_apis(permission_id,method,path,created_at)
   VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING`, permission, op[0], op[1]); err != nil {
			return err
		}
	}
	return tx.Commit()
}
