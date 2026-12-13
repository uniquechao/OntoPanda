package modeling

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"

	kr "github.com/go-kratos/kratos/v2/errors"

	pb "go-wind-admin/api/gen/go/modeling/service/v1"
)

// A version owns its graph. A model row lock serializes graph changes with
// publication so a client cannot write to a superseded version.
type graphTx struct {
	*sql.Tx
	context.Context
	id      string
	version int32
}

type mutation func(graphTx, publishedModel) error

func (s Store) graph(ctx context.Context, id string, version int32, focus string, change mutation) (*pb.InstanceView, error) {
	if !validKey(id) || version < 1 || (focus != "" && !recordKey.MatchString(focus)) {
		return nil, invalid("请选择已发布模型和有效的实例编号")
	}
	opts := &sql.TxOptions{}
	lock := " FOR UPDATE"
	if change == nil {
		opts.ReadOnly, opts.Isolation, lock = true, sql.LevelRepeatableRead, ""
	}
	tx, err := s.DB.BeginTx(ctx, opts)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	g := graphTx{tx, ctx, id, version}
	var latest int32
	var doc []byte
	err = tx.QueryRowContext(ctx, `SELECT published FROM onto_models WHERE id=$1`+lock, id).Scan(&latest)
	if err == nil {
		err = tx.QueryRowContext(ctx, `SELECT document FROM onto_model_versions WHERE model_id=$1 AND number=$2`, id, version).Scan(&doc)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, kr.NotFound("VERSION_NOT_FOUND", "找不到指定的已发布版本")
	}
	if err != nil {
		return nil, err
	}
	if change != nil {
		if version != latest {
			return nil, kr.Conflict("STALE_VERSION", "模型已发布新版本，请刷新后重试")
		}
		var model publishedModel
		if err = json.Unmarshal(doc, &model); err != nil {
			return nil, err
		}
		if err = change(g, model); err != nil {
			return nil, err
		}
	}
	view := &pb.InstanceView{Document: string(doc), Writable: latest == version}
	if err = g.read(view, focus); err != nil {
		return nil, err
	}
	return view, tx.Commit()
}

func (g graphTx) read(view *pb.InstanceView, focus string) error {
	rows, err := g.QueryContext(g.Context, `SELECT ref,kind,source,target,attributes FROM onto_connections
		WHERE model_id=$1 AND version=$2 AND removed_at IS NULL AND ($3='' OR source=$3 OR target=$3) ORDER BY ref`,
		g.id, g.version, focus)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		e := new(pb.Connection)
		if err = rows.Scan(&e.Ref, &e.Kind, &e.Source, &e.Target, &e.Attributes); err != nil {
			return err
		}
		view.Edges = append(view.Edges, e)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	nodes, err := g.QueryContext(g.Context, `SELECT i.key,i.kind,i.title,i.attributes,i.revision FROM onto_instances i
		WHERE i.model_id=$1 AND i.version=$2 AND ($3='' OR i.key=$3 OR EXISTS (
			SELECT 1 FROM onto_connections e WHERE e.model_id=$1 AND e.version=$2 AND e.removed_at IS NULL AND
			((e.source=$3 AND e.target=i.key) OR (e.target=$3 AND e.source=i.key)))) ORDER BY i.key`, g.id, g.version, focus)
	if err != nil {
		return err
	}
	defer nodes.Close()
	for nodes.Next() {
		n := new(pb.Instance)
		if err = nodes.Scan(&n.Key, &n.Kind, &n.Title, &n.Attributes, &n.Revision); err != nil {
			return err
		}
		view.Nodes = append(view.Nodes, n)
	}
	if err = nodes.Err(); err != nil {
		return err
	}
	if focus != "" && len(view.Nodes) == 0 {
		return kr.NotFound("INSTANCE_NOT_FOUND", "实例不存在")
	}
	return nil
}

func (s Store) InstanceGraph(ctx context.Context, req *pb.GraphQuery) (*pb.InstanceView, error) {
	return s.graph(ctx, req.GetId(), req.GetVersion(), req.GetFocus(), nil)
}

func (s Store) SaveInstance(ctx context.Context, r *pb.SaveInstanceRequest, actor int64) (*pb.InstanceView, error) {
	return s.graph(ctx, r.GetId(), r.GetVersion(), "", func(g graphTx, model publishedModel) error {
		n := r.GetNode()
		def, ok := model.Types[n.GetKind()]
		if !ok || !recordKey.MatchString(n.Key) || !validLabel(n.Title, 120) || n.Revision < 0 {
			return invalid("检查实例编号、类型和名称")
		}
		if err := def.validate(n.Attributes); err != nil {
			return err
		}
		title := strings.TrimSpace(n.Title)
		var res sql.Result
		var err error
		if n.Revision == 0 {
			var count int
			if err = g.QueryRowContext(ctx, `SELECT count(*) FROM onto_instances WHERE model_id=$1 AND version=$2`, g.id, g.version).Scan(&count); err != nil {
				return err
			}
			if count >= 500 {
				return invalid("当前模型版本已达到 500 个实例上限")
			}
			res, err = g.ExecContext(ctx, `INSERT INTO onto_instances(model_id,version,key,kind,title,attributes,created_by,updated_by)
				VALUES($1,$2,$3,$4,$5,$6,$7,$7) ON CONFLICT DO NOTHING`, g.id, g.version, n.Key, n.Kind, title, n.Attributes, actor)
		} else {
			res, err = g.ExecContext(ctx, `UPDATE onto_instances SET title=$5,attributes=$6,updated_by=$7,
				revision=revision+1,updated_at=now() WHERE model_id=$1 AND version=$2 AND key=$3 AND kind=$4 AND revision=$8`,
				g.id, g.version, n.Key, n.Kind, title, n.Attributes, actor, n.Revision)
		}
		return changed(res, err, "编号已存在或实例已更新，请刷新后重试")
	})
}

func changed(result sql.Result, err error, message string) error {
	if err != nil {
		return err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows != 1 {
		return kr.Conflict("INSTANCE_CONFLICT", message)
	}
	return nil
}

func (s Store) Connect(ctx context.Context, r *pb.ConnectRequest, actor int64) (*pb.InstanceView, error) {
	return s.graph(ctx, r.GetId(), r.GetVersion(), "", func(g graphTx, model publishedModel) error {
		def, ok := model.Links[r.Kind]
		if !ok || !recordKey.MatchString(r.Source) || !recordKey.MatchString(r.Target) {
			return invalid("请检查关系类型和两端实例编号")
		}
		if err := def.validate(r.Attributes); err != nil {
			return err
		}
		var valid bool
		var count int
		err := g.QueryRowContext(ctx, `SELECT
			EXISTS(SELECT 1 FROM onto_instances WHERE model_id=$1 AND version=$2 AND key=$3 AND kind=$4)
			AND EXISTS(SELECT 1 FROM onto_instances WHERE model_id=$1 AND version=$2 AND key=$5 AND kind=$6),
			(SELECT count(*) FROM onto_connections WHERE model_id=$1 AND version=$2 AND removed_at IS NULL)`,
			g.id, g.version, r.Source, def.From, r.Target, def.To).Scan(&valid, &count)
		if err != nil {
			return err
		}
		if !valid {
			return invalid("实例不存在、跨版本或不符合关系方向")
		}
		if count >= 2000 {
			return invalid("当前模型版本已达到 2000 条关系上限")
		}
		res, err := g.ExecContext(ctx, `INSERT INTO onto_connections(model_id,version,kind,source,target,attributes,created_by)
			VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, g.id, g.version, r.Kind, r.Source, r.Target, r.Attributes, actor)
		return changed(res, err, "这条关系已存在")
	})
}

func (s Store) Disconnect(ctx context.Context, r *pb.DisconnectRequest, actor int64) (*pb.InstanceView, error) {
	return s.graph(ctx, r.GetId(), r.GetVersion(), "", func(g graphTx, _ publishedModel) error {
		ref, err := strconv.ParseInt(r.Ref, 10, 64)
		if err != nil || ref <= 0 {
			return invalid("关系编号无效")
		}
		res, err := g.ExecContext(ctx, `UPDATE onto_connections SET removed_by=$4,removed_at=now()
			WHERE model_id=$1 AND version=$2 AND ref=$3 AND removed_at IS NULL`, g.id, g.version, ref, actor)
		return changed(res, err, "此关系已解除或不存在")
	})
}
