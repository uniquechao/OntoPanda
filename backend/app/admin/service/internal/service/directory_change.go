package service

import (
	"context"
	"database/sql"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/tx7do/go-utils/trans"
	pb "go-wind-admin/api/gen/go/directory/service/v1"
	id "go-wind-admin/api/gen/go/identity/service/v1"
	perm "go-wind-admin/api/gen/go/permission/service/v1"
	"go-wind-admin/pkg/constants"
	"go-wind-admin/pkg/passwordcrypto"
	"google.golang.org/protobuf/types/known/fieldmaskpb"
)

var directoryCode = regexp.MustCompile("^[a-zA-Z][a-zA-Z0-9_.:-]{1,62}$")
var requestKey = regexp.MustCompile("^[a-zA-Z0-9_-]{12,80}$")
var menuPaths = []string{"/ontology/model", "/ontology/instances", "/ontology/studio", "/developer/templates", "/developer/components", "/developer/markdown", "/developer/brand", "/developer/icons"}

func checkLinks(c catalog, k string, ids []string) error {
	for i, v := range ids {
		x := c[k][v]
		if x == nil || slices.Contains(ids[:i], v) || x.Status == "OFF" || x.Status == "DISABLED" {
			return invalid("关联项不存在、已停用或重复，请重新选择")
		}
		if (k == "roles" || k == "permissions") && x.Locked {
			return denied()
		}
	}
	return nil
}

func validateChange(c catalog, a directoryAccess, q *pb.DirectoryCommand) (*entry, error) {
	x, k := q.Item, q.Resource
	if x == nil || !slices.Contains([]string{"create", "update", "status", "reset", "delete", "profile"}, q.Action) || (k == "access" || k == "audit") {
		return nil, invalid("请选择有效操作")
	}
	if !a.admin && (k != "users" || q.Action != "profile") {
		return nil, denied()
	}
	old := c[k][x.Id]
	if q.Action != "create" {
		if old == nil || !a.admin && !a.allows(c, old, "edit") {
			return nil, missing()
		}
		if old.Locked || k == "permissions" && constants.IsReservedPermissionCode(old.Code) {
			return nil, denied()
		}
		if old.Revision != x.Revision {
			return nil, conflict("数据已更新，请关闭后重新打开")
		}
		if q.Action == "profile" {
			if k != "users" || x.Code != "" || x.Status != "" || x.Email != "" || x.Mobile != "" || len(x.Roles)+len(x.Units)+len(x.Permissions) > 0 || q.Password != "" {
				return nil, denied()
			}
			if strings.TrimSpace(x.Name) == "" || utf8.RuneCountInString(x.Name) > 60 {
				return nil, invalid("请填写有效姓名")
			}
			return old, nil
		}
		if q.Action == "reset" {
			if k != "users" {
				return nil, denied()
			}
			return old, nil
		}
		if q.Action == "delete" || q.Action == "status" {
			if q.Action == "delete" && old.Status != "OFF" && old.Status != "DISABLED" {
				return nil, conflict("请先停用，再删除")
			}
			if old.Status == "ON" || old.Status == "NORMAL" || q.Action == "delete" {
				if k == "permissions" && q.Action == "delete" && len(old.Apis)+len(old.Menus) > 0 {
					return nil, conflict("请先解除菜单和接口绑定")
				}
				if len(old.Reasons) > 0 {
					return nil, conflict("仍有引用 · " + strings.Join(old.Reasons, "，"))
				}
				if old.Members > 0 && (q.Action == "delete" || k == "org-units") {
					return nil, conflict("请先移除成员或解除关联")
				}
				if k == "menus" || k == "org-units" || k == "roles" {
					for _, v := range c[k] {
						if v.Parent == old.Id {
							return nil, conflict("请先迁移下级节点")
						}
					}
				}
			} else if (k == "org-units" || k == "menus") && old.Parent != "" && c[k][old.Parent].GetStatus() != "ON" {
				return nil, conflict("请先启用上级节点")
			}
			return old, nil
		}
		if x.Code != old.Code {
			return nil, invalid("创建后不能修改标识")
		}
		x.Status = old.Status
	} else {
		if x.Id != "" {
			return nil, invalid("新记录不能指定 ID")
		}
		x.Status = "ON"
		if k == "users" {
			x.Status = "NORMAL"
			if q.Reason == "Excel 导入" {
				x.Status = "DISABLED"
			}
		}
	}
	x.Name = strings.TrimSpace(x.Name)
	if x.Name == "" || utf8.RuneCountInString(x.Name) > 100 || !directoryCode.MatchString(x.Code) || x.Rank < 0 || utf8.RuneCountInString(x.Description) > 500 {
		return nil, invalid("请核对名称、标识、排序与说明")
	}
	for _, y := range c[k] {
		if y.Id != x.Id && strings.EqualFold(x.Code, y.Code) {
			return nil, conflict("该标识已存在")
		}
	}
	if (k == "menus" || k == "org-units") && x.Parent != "" {
		p := c[k][x.Parent]
		if p == nil || p.Status != "ON" || old != nil && under(c[k], p.Id, x.Id) {
			return nil, invalid("上级不存在、已停用或形成循环")
		}
		if k == "menus" && (p.Kind == "BUTTON" || x.Kind != "BUTTON" && p.Kind != "CATALOG") {
			return nil, invalid("请检查菜单层级")
		}
	}
	switch k {
	case "org-units":
		if _, ok := id.OrgUnit_Type_value[x.Kind]; !ok {
			return nil, invalid("请选择组织类型")
		}
		if x.Leader != "" && c["users"][x.Leader].GetStatus() != "NORMAL" {
			return nil, invalid("请选择有效负责人")
		}
	case "users":
		if len(x.Units) == 0 || len(x.Roles) == 0 {
			return nil, invalid("请选择主组织和角色")
		}
		if err := checkLinks(c, "org-units", x.Units); err != nil {
			return nil, err
		}
		if err := checkLinks(c, "roles", x.Roles); err != nil {
			return nil, err
		}
	case "roles":
		if constants.IsReservedRoleCode(x.Code) {
			return nil, denied()
		}
		if _, ok := id.DataScope_value[x.Scope]; !ok || id.DataScope_value[x.Scope] == 0 {
			return nil, invalid("请选择数据范围")
		}
		if x.Scope == "SELECTED_UNITS" {
			if len(x.Units) == 0 {
				return nil, invalid("请指定组织")
			}
			if err := checkLinks(c, "org-units", x.Units); err != nil {
				return nil, err
			}
		} else {
			x.Units = nil
		}
		if err := checkLinks(c, "permissions", x.Permissions); err != nil {
			return nil, err
		}
		if !a.platform {
			for _, v := range x.Permissions {
				p := c["permissions"][v]
				if p.Code != constants.SystemAccessBackendPermissionCode && !slices.ContainsFunc(a.me.Roles, func(r string) bool { return slices.Contains(c["roles"][r].GetGrants(), p.Code) }) {
					return nil, denied()
				}
			}
		}
	case "permissions":
		if constants.IsReservedPermissionCode(x.Code) {
			return nil, denied()
		}
		if c["groups"][x.Parent] == nil {
			return nil, invalid("请选择权限分组")
		}
		if err := checkLinks(c, "menus", x.Menus); err != nil {
			return nil, err
		}
		if err := checkLinks(c, "apis", x.Apis); err != nil {
			return nil, err
		}
	case "menus":
		if !slices.Contains([]string{"CATALOG", "MENU", "BUTTON"}, x.Kind) {
			return nil, invalid("请选择菜单类型")
		}
		if x.Kind == "MENU" && !slices.Contains(menuPaths, x.Path) {
			return nil, invalid("请选择已注册路由")
		}
		if x.Kind != "MENU" {
			x.Path = "/custom/" + x.Code
		}
		if x.Kind == "BUTTON" && c[k][x.Parent].GetKind() != "MENU" {
			return nil, invalid("操作项须归属页面")
		}
		for _, y := range c[k] {
			if y.Id != x.Id && y.Path == x.Path {
				return nil, conflict("该路径已绑定其他菜单")
			}
		}
	}
	return old, nil
}

func (s DirectoryService) Change(ctx context.Context, q *pb.DirectoryCommand) (*pb.ChangeResult, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	// Serialize dependency checks across replicas while the GoWind repositories own their transactions.
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(62403199)"); err != nil {
		return nil, err
	}
	c, a, err := directoryContext(ctx, tx, q.Resource, q.Tenant)
	if err != nil {
		return nil, err
	}
	if !requestKey.MatchString(q.RequestId) {
		return nil, invalid("缺少请求编号")
	}
	result := new(pb.ChangeResult)
	err = tx.QueryRowContext(ctx, "SELECT target,summary FROM onto_directory_history WHERE tenant=$1 AND actor=$2 AND request_id=$3 AND resource=$4 AND action=$5", a.tenant, a.actor, q.RequestId, q.Resource, q.Action).Scan(&result.Id, &result.Impact)
	if err == nil {
		return result, nil
	}
	if err != sql.ErrNoRows {
		return nil, err
	}
	old, err := validateChange(c, a, q)
	if err != nil {
		return nil, err
	}
	x := q.Item
	if q.Action == "reset" || q.Resource == "users" && q.Action == "create" {
		plain, e := passwordcrypto.DecryptTransferPassword(q.Password)
		if e != nil || len(plain) < 12 || len(plain) > 72 {
			return nil, invalid("密码须为 12 至 72 字节，并符合密码策略")
		}
	}
	result.Id = x.Id
	result.Impact = map[string]string{"create": "新增", "update": "修改", "delete": "删除", "status": "切换状态", "reset": "重置密码", "profile": "修改姓名"}[q.Action] + " · " + x.Name
	if old != nil {
		result.Impact = fmt.Sprintf("%s · %s，关联 %d 项", strings.Split(result.Impact, " · ")[0], old.Name, old.Members)
		if q.Action == "update" {
			if q.Resource == "roles" {
				result.Impact += fmt.Sprintf("，授权 %d → %d 项，范围 %s → %s", len(old.Permissions), len(x.Permissions), old.Scope, x.Scope)
			}
			if q.Resource == "users" {
				result.Impact += fmt.Sprintf("，组织 %d → %d，角色 %d → %d", len(old.Units), len(x.Units), len(old.Roles), len(x.Roles))
			}
		}
	}
	if q.Reason == "Excel 导入" || q.Reason == "批量操作" {
		result.Impact = q.Reason + " · " + result.Impact
	}
	result.Revision = digest([]any{a.actor, q.Action, q.Resource, q.RequestId, q.Reason, q.Password, x, c})
	if q.Preview {
		return result, nil
	}
	if q.Expected != result.Revision {
		return nil, conflict("关联数据发生变化，请重新预览")
	}
	if q.Action == "profile" {
		_, err = tx.ExecContext(ctx, "UPDATE sys_users SET realname=$1, updated_by=$2,updated_at=now() WHERE id=$3 AND tenant_id=$4", strings.TrimSpace(x.Name), a.actor, number(x.Id), a.tenant)
	} else {
		err = s.persist(ctx, a, q, old)
	}
	if err != nil {
		return nil, conflict("保存失败，请检查标识、关联项及密码策略，刷新后核对结果")
	}
	if q.Action == "create" {
		next := catalog{}
		if err = next.read(ctx, tx, q.Resource, a.tenant); err != nil {
			return nil, err
		}
		for _, v := range next[q.Resource] {
			if v.Code == x.Code {
				result.Id = v.Id
				break
			}
		}
		if result.Id == "" {
			return nil, conflict("未能确认新记录，请刷新核对")
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO onto_directory_history(tenant,actor,request_id,resource,target,action,summary) VALUES($1,$2,$3,$4,$5,$6,$7)", a.tenant, a.actor, q.RequestId, q.Resource, result.Id, q.Action, result.Impact)
	if err != nil || tx.Commit() != nil {
		return nil, conflict("变更记录写入失败，请刷新核对")
	}
	return result, nil
}

func ids(values []string) []int64 {
	out := make([]int64, len(values))
	for i, v := range values {
		out[i] = number(v)
	}
	return out
}
func mask(names ...string) *fieldmaskpb.FieldMask { return &fieldmaskpb.FieldMask{Paths: names} }
func (s DirectoryService) persist(ctx context.Context, a directoryAccess, q *pb.DirectoryCommand, old *entry) error {
	x := q.Item
	n := number(x.Id)
	var err error
	if q.Action == "delete" {
		switch q.Resource {
		case "users":
			_, err = s.Users.Delete(ctx, &id.DeleteUserRequest{QueryBy: &id.DeleteUserRequest_Id{Id: n}})
		case "org-units":
			_, err = s.Units.Delete(ctx, &id.DeleteOrgUnitRequest{QueryBy: &id.DeleteOrgUnitRequest_Id{Id: n}})
		case "roles":
			_, err = s.Roles.Delete(ctx, &perm.DeleteRoleRequest{QueryBy: &perm.DeleteRoleRequest_Id{Id: n}})
		case "menus":
			_, err = s.Menus.Delete(ctx, &perm.DeleteMenuRequest{QueryBy: &perm.DeleteMenuRequest_Id{Id: n}})
		case "permissions":
			_, err = s.Permissions.Delete(ctx, &perm.DeletePermissionRequest{QueryBy: &perm.DeletePermissionRequest_Id{Id: n}})
		}
		return err
	}
	if q.Action == "reset" {
		_, err = s.Users.EditUserPassword(ctx, &id.EditUserPasswordRequest{UserId: n, NewPassword: q.Password})
		return err
	}
	status := q.Action == "status"
	if status {
		x = old
		x.Status = map[string]string{"ON": "OFF", "OFF": "ON", "NORMAL": "DISABLED", "DISABLED": "NORMAL"}[old.Status]
		if x.Status == "" {
			return invalid("状态无法切换")
		}
	}
	parent := number(x.Parent)
	switch q.Resource {
	case "users":
		data := &id.User{Username: &x.Code, Realname: &x.Name, Mobile: &x.Mobile, Email: &x.Email, Description: &x.Description, TenantId: &a.tenant, Status: id.User_Status(id.User_Status_value[x.Status]).Enum(), RoleIds: ids(x.Roles), OrgUnitIds: ids(x.Units)}
		if x.Mobile == "" {
			data.Mobile = nil
		}
		if x.Email == "" {
			data.Email = nil
		}
		if old == nil {
			_, err = s.Users.Create(ctx, &id.CreateUserRequest{Data: data, Password: &q.Password})
		} else {
			m := mask("realname", "mobile", "email", "description")
			if !slices.Equal(x.Roles, old.Roles) {
				m.Paths = append(m.Paths, "role_ids")
			}
			if !slices.Equal(x.Units, old.Units) {
				m.Paths = append(m.Paths, "org_unit_ids")
			}
			if status {
				m = mask("status")
			}
			_, err = s.Users.Update(ctx, &id.UpdateUserRequest{Id: n, Data: data, UpdateMask: m})
		}
	case "org-units":
		data := &id.OrgUnit{Code: &x.Code, Name: &x.Name, Type: id.OrgUnit_Type(id.OrgUnit_Type_value[x.Kind]).Enum(), Status: id.OrgUnit_Status(id.OrgUnit_Status_value[x.Status]).Enum(), Description: &x.Description, SortOrder: trans.Ptr(uint32(x.Rank)), TenantId: &a.tenant}
		if parent > 0 || old != nil && old.Parent != "" {
			data.ParentId = &parent
		}
		if x.Leader != "" {
			data.LeaderId = trans.Ptr(number(x.Leader))
		}
		if old == nil {
			_, err = s.Units.Create(ctx, &id.CreateOrgUnitRequest{Data: data})
		} else {
			m := mask("name", "type", "description", "sort_order", "leader_id", "parent_id")
			if status {
				m = mask("status")
			}
			_, err = s.Units.Update(ctx, &id.UpdateOrgUnitRequest{Id: n, Data: data, UpdateMask: m})
		}
	case "roles":
		typ := perm.Role_SYSTEM
		if a.tenant > 0 {
			typ = perm.Role_TENANT
		}
		data := &perm.Role{Code: &x.Code, Name: &x.Name, Type: typ.Enum(), TenantId: &a.tenant, Status: perm.Role_Status(perm.Role_Status_value[x.Status]).Enum(), Description: &x.Description, DataScope: id.DataScope(id.DataScope_value[x.Scope]).Enum(), Permissions: ids(x.Permissions), OrgUnits: ids(x.Units)}
		if old == nil {
			_, err = s.Roles.Create(ctx, &perm.CreateRoleRequest{Data: data})
		} else {
			m := mask("name", "description", "data_scope", "org_units", "permissions")
			if status {
				m = mask("status")
			}
			_, err = s.Roles.Update(ctx, &perm.UpdateRoleRequest{Id: n, Data: data, UpdateMask: m})
		}
	case "menus":
		data := &perm.Menu{Name: &x.Code, Path: &x.Path, Type: perm.Menu_Type(perm.Menu_Type_value[x.Kind]).Enum(), Status: perm.Menu_Status(perm.Menu_Status_value[x.Status]).Enum(), Meta: &perm.MenuMeta{Title: &x.Name, Order: &x.Rank, Icon: &x.Icon, HideInMenu: &x.Hidden}}
		if parent > 0 || old != nil && old.Parent != "" {
			data.ParentId = &parent
		}
		if old == nil {
			_, err = s.Menus.Create(ctx, &perm.CreateMenuRequest{Data: data})
		} else {
			m := mask("path", "type", "parent_id", "meta.title", "meta.icon", "meta.order", "meta.hideInMenu")
			if status {
				m = mask("status")
			}
			_, err = s.Menus.Update(ctx, &perm.UpdateMenuRequest{Id: n, Data: data, UpdateMask: m})
		}
	case "permissions":
		data := &perm.Permission{Code: &x.Code, Name: &x.Name, GroupId: &parent, Status: perm.Permission_Status(perm.Permission_Status_value[x.Status]).Enum(), Description: &x.Description, MenuIds: ids(x.Menus), ApiIds: ids(x.Apis)}
		if old == nil {
			_, err = s.Permissions.Create(ctx, &perm.CreatePermissionRequest{Data: data})
		} else {
			m := mask("name", "description", "group_id", "menu_ids", "api_ids")
			if status {
				m = mask("status")
			}
			_, err = s.Permissions.Update(ctx, &perm.UpdatePermissionRequest{Id: n, Data: data, UpdateMask: m})
		}
	}
	return err
}
