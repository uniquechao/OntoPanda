package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"

	"database/sql"
	kr "github.com/go-kratos/kratos/v2/errors"
	"github.com/xuri/excelize/v2"
	pb "go-wind-admin/api/gen/go/directory/service/v1"
)

var directoryColumns = map[string][]string{
	"users":       {"登录账号", "姓名", "组织编码（主组织在前）", "角色编码"},
	"org-units":   {"唯一标识", "组织名称", "类型", "上级组织编码", "负责人账号", "排序", "说明"},
	"roles":       {"唯一标识", "角色名称", "数据范围", "指定组织编码", "权限编码", "说明"},
	"menus":       {"唯一标识", "菜单名称", "类型", "上级菜单标识", "注册路径", "图标", "排序", "隐藏"},
	"permissions": {"唯一标识", "权限名称", "分组名称", "菜单标识", "接口（方法 路径）", "说明"},
}

func (c catalog) cell(kind string, keys ...string) string {
	var names []string
	for _, key := range keys {
		if x := c[kind][key]; x != nil {
			if kind == "groups" || kind == "apis" {
				names = append(names, x.Name)
			} else {
				names = append(names, x.Code)
			}
		}
	}
	return strings.Join(names, ",")
}
func (c catalog) cells(kind string, x *entry) []string {
	values := []string{x.Code, x.Name}
	rank := strconv.Itoa(int(x.Rank))
	switch kind {
	case "users":
		values = append(values, c.cell("org-units", x.Units...), c.cell("roles", x.Roles...))
	case "org-units":
		values = append(values, x.Kind, c.cell(kind, x.Parent), c.cell("users", x.Leader), rank, x.Description)
	case "roles":
		values = append(values, x.Scope, c.cell("org-units", x.Units...), c.cell("permissions", x.Permissions...), x.Description)
	case "menus":
		values = append(values, x.Kind, c.cell(kind, x.Parent), x.Path, x.Icon, rank, strconv.FormatBool(x.Hidden))
	case "permissions":
		values = append(values, c.cell("groups", x.Parent), c.cell("menus", x.Menus...), c.cell("apis", x.Apis...), x.Description)
	}
	return values
}

func (c catalog) parseRow(kind string, values []string, n int, seen map[string]bool) *entry {
	x := &entry{Code: values[0], Name: values[1], Updated: strconv.Itoa(n)}
	code := strings.ToLower(x.Code)
	if seen[code] {
		x.Reasons = append(x.Reasons, "文件内标识重复")
	}
	seen[code] = true
	links := func(k, str string) []string {
		var keys []string
		if str == "" {
			return nil
		}
		for _, part := range strings.Split(strings.ReplaceAll(str, "，", ","), ",") {
			key := ""
			for _, v := range c[k] {
				if c.cell(k, v.Id) == strings.TrimSpace(part) {
					if key != "" {
						key = ""
						break
					}
					key = v.Id
				}
			}
			if key == "" {
				x.Reasons = append(x.Reasons, "关联项不存在或重名 · "+part)
			} else {
				keys = append(keys, key)
			}
		}
		return keys
	}
	one := func(k, v string) string {
		ids := links(k, v)
		if len(ids) == 1 {
			return ids[0]
		}
		if len(ids) > 1 {
			x.Reasons = append(x.Reasons, "仅能指定一个上级或负责人")
		}
		return ""
	}
	rank := func(v string) {
		if v == "" {
			return
		}
		number, err := strconv.ParseInt(v, 10, 32)
		if err != nil || number < 0 {
			x.Reasons = append(x.Reasons, "排序必须是非负整数")
		}
		x.Rank = int32(number)
	}
	switch kind {
	case "users":
		x.Units = links("org-units", values[2])
		x.Roles = links("roles", values[3])
	case "org-units":
		x.Kind = values[2]
		x.Parent = one(kind, values[3])
		x.Leader = one("users", values[4])
		rank(values[5])
		x.Description = values[6]
	case "roles":
		x.Scope = values[2]
		x.Units = links("org-units", values[3])
		x.Permissions = links("permissions", values[4])
		x.Description = values[5]
	case "menus":
		x.Kind = values[2]
		x.Parent = one(kind, values[3])
		x.Path = values[4]
		x.Icon = values[5]
		rank(values[6])
		x.Hidden = values[7] == "true" || values[7] == "是"
	case "permissions":
		x.Parent = one("groups", values[2])
		x.Menus = links("menus", values[3])
		x.Apis = links("apis", values[4])
		x.Description = values[5]
	}
	return x
}

// Use a bounded reader, reject formula cells and write every exported field as text.
func parseDirectoryFile(c catalog, a directoryAccess, kind string, b []byte) (*pb.WorkbookResult, error) {
	if len(b) == 0 || len(b) > 512*1024 {
		return nil, invalid("请选择 512 KB 以内的 Excel 模板文件")
	}
	f, err := excelize.OpenReader(bytes.NewReader(b), excelize.Options{UnzipSizeLimit: 8 << 20, UnzipXMLSizeLimit: 8 << 20})
	if err != nil {
		return nil, invalid("工作簿格式错误或解压后过大")
	}
	defer f.Close()
	sheet := f.GetSheetName(0)
	rows, err := f.Rows(sheet)
	if err != nil {
		return nil, invalid("无法读取工作表")
	}
	defer rows.Close()
	columns := directoryColumns[kind]
	result := new(pb.WorkbookResult)
	seen := map[string]bool{}
	for n := 1; rows.Next(); n++ {
		if n > 201 {
			return nil, invalid("每次最多导入 200 行")
		}
		row, err := rows.Columns()
		if err != nil || len(row) > len(columns) {
			return nil, invalid("请保留原模板列，禁止添加其他字段")
		}
		if len(row) == 0 {
			continue
		}
		for len(row) < len(columns) {
			row = append(row, "")
		}
		for i, text := range row {
			cell, _ := excelize.CoordinatesToCellName(i+1, n)
			formula, e := f.GetCellFormula(sheet, cell)
			if e != nil || formula != "" || len(text) > 2048 {
				return nil, invalid("不支持公式或超长单元格 · " + cell)
			}
			row[i] = strings.TrimSpace(text)
			if n == 1 && row[i] != columns[i] {
				return nil, invalid("表头不匹配，请下载当前页面模板")
			}
		}
		if n == 1 {
			continue
		}
		x := c.parseRow(kind, row, n, seen)
		if _, err = validateChange(c, a, &pb.DirectoryCommand{Item: x, Resource: kind, Action: "create"}); err != nil {
			x.Reasons = append(x.Reasons, kr.FromError(err).Message)
		}
		result.Rows = append(result.Rows, x)
	}
	if rows.Error() != nil || len(result.Rows) == 0 {
		return nil, invalid("未读到有效数据行")
	}
	result.Total = int32(len(result.Rows))
	return result, nil
}

func (s DirectoryService) Workbook(ctx context.Context, req *pb.WorkbookRequest) (*pb.WorkbookResult, error) {
	q := req.Query
	if q == nil || directoryColumns[q.Resource] == nil {
		return nil, denied()
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	c, a, err := directoryContext(ctx, tx, q.Resource, q.Tenant)
	if err != nil {
		return nil, err
	}
	if !a.admin {
		return nil, denied()
	}
	result := new(pb.WorkbookResult)
	switch req.Action {
	case "import":
		result, err = parseDirectoryFile(c, a, q.Resource, req.File)
		if err != nil {
			return nil, err
		}
	case "export", "template":
		f := excelize.NewFile()
		defer f.Close()
		sheet := f.GetSheetName(0)
		cols := directoryColumns[q.Resource]
		if req.Action == "export" {
			cols = append(append([]string{}, cols...), "状态")
		}
		write := func(n int, fields []string) error {
			for i, text := range fields {
				cell, _ := excelize.CoordinatesToCellName(i+1, n)
				if err := f.SetCellStr(sheet, cell, text); err != nil {
					return err
				}
			}
			return nil
		}
		if err = write(1, cols); err != nil {
			return nil, err
		}
		last, _ := excelize.ColumnNumberToName(len(cols))
		if err = f.SetColWidth(sheet, "A", last, 26); err != nil {
			return nil, err
		}
		if req.Action == "export" {
			for _, x := range ordered(c[q.Resource]) {
				if !matches(c, q, x) {
					continue
				}
				result.Total++
				if result.Total > 10000 {
					return nil, invalid("请将导出结果筛选到一万条以内")
				}
				if err = write(int(result.Total)+1, append(c.cells(q.Resource, x), x.Status)); err != nil {
					return nil, err
				}
			}
		}
		buf, err := f.WriteToBuffer()
		if err != nil {
			return nil, err
		}
		result.File = buf.Bytes()
	default:
		return nil, invalid("不支持的工作簿操作")
	}
	key := make([]byte, 16)
	if _, err = rand.Read(key); err != nil {
		return nil, err
	}
	action := map[string]string{"import": "导入预检", "export": "导出", "template": "下载模板"}[req.Action]
	_, err = tx.ExecContext(ctx, `INSERT INTO onto_directory_history(tenant,actor,request_id,resource,target,action,summary) VALUES($1,$2,$3,$4,'*',$5,$6)`, a.tenant, a.actor, hex.EncodeToString(key), q.Resource, req.Action, fmt.Sprintf("%s · %d 行", action, result.Total))
	if err != nil {
		return nil, err
	}
	return result, tx.Commit()
}

func directoryAudit(ctx context.Context, tx *sql.Tx, a directoryAccess, q *pb.DirectoryQuery) (*pb.DirectoryPage, error) {
	if !a.admin {
		return nil, denied()
	}
	size := max(1, min(100, int(q.Size)))
	page := &pb.DirectoryPage{}
	rows, err := tx.QueryContext(ctx, `SELECT h.created_at, coalesce(u.username,h.actor::text), h.resource,h.target,h.action,h.summary,h.request_id,count(*) over()
 FROM onto_directory_history h LEFT JOIN sys_users u ON u.id=h.actor AND u.tenant_id=h.tenant
 WHERE h.tenant=$1 AND ($2='' OR h.resource=$2) AND ($3='' OR h.action=$3)
 AND ($4='' OR strpos(lower(concat_ws(' ',u.username,h.actor::text,h.target,h.summary,h.request_id)),lower($4))>0)
 ORDER BY h.created_at DESC,h.request_id LIMIT $5 OFFSET $6`, a.tenant, q.Filter, q.Status, strings.TrimSpace(q.Search), size, max(0, int(q.Page)-1)*size)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		x := new(entry)
		var ts time.Time
		if err = rows.Scan(&ts, &x.Name, &x.Kind, &x.Code, &x.Status, &x.Description, &x.Id, &page.Total); err != nil {
			return nil, err
		}
		x.Updated = ts.Format(time.RFC3339)
		page.Items = append(page.Items, x)
	}
	return page, rows.Err()
}
