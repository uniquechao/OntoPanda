package modeling

import (
	"context"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"strings"
	"time"

	kr "github.com/go-kratos/kratos/v2/errors"

	pb "go-wind-admin/api/gen/go/modeling/service/v1"
	"go-wind-admin/domains/plm"
)

//go:embed schema.sql
var schema string

type Store struct{ DB *sql.DB }

// Migrate runs only in the migration Job, after GoWind has seeded permissions.
func (s Store) Migrate(ctx context.Context) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, schema); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO onto_models(id,title,revision,draft,updated_by)
		VALUES ('plm','PLM 工程变更',1,$1,0) ON CONFLICT DO NOTHING`, plm.Draft()); err != nil {
		return err
	}
	// Seed bindings once. Re-running a migration must not restore revoked grants.
	if _, err = tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS onto_migrations(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`); err != nil {
		return err
	}
	modelAPIs := [][3]string{
		{"GET", "/admin/v1/model", pb.OperationModelingServiceCurrent},
		{"GET", "/admin/v1/modeling", pb.OperationModelingServiceListModels},
		{"GET", "/admin/v1/modeling/snapshot", pb.OperationModelingServiceReadModel},
		{"POST", "/admin/v1/modeling/draft", pb.OperationModelingServiceSaveDraft},
		{"POST", "/admin/v1/modeling/publish", pb.OperationModelingServicePublish},
	}
	instanceAPIs := [][3]string{
		{"GET", "/admin/v1/instances", pb.OperationModelingServiceInstanceGraph},
		{"POST", "/admin/v1/instances/save", pb.OperationModelingServiceSaveInstance},
		{"POST", "/admin/v1/instances/connect", pb.OperationModelingServiceConnect},
		{"POST", "/admin/v1/instances/disconnect", pb.OperationModelingServiceDisconnect},
	}
	for _, migration := range []struct {
		name string
		apis [][3]string
	}{{"modeling-v1", modelAPIs}, {"instances-v1", instanceAPIs}} {
		err = tx.QueryRowContext(ctx, `INSERT INTO onto_migrations(name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING name`, migration.name).Scan(&migration.name)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return err
		}
		for _, api := range migration.apis {
			if _, err = tx.ExecContext(ctx, `INSERT INTO sys_apis(method,path,operation,module,business_module,status,scope,created_at)
				VALUES($1,$2,$3,'ModelingService','SYSTEM','ON','ADMIN',now()) ON CONFLICT DO NOTHING`, api[0], api[1], api[2]); err != nil {
				return err
			}
			code := "sys:platform_admin"
			if api[1] == "/admin/v1/model" {
				code = "sys:access_backend"
			}
			var permission int64
			if err = tx.QueryRowContext(ctx, `SELECT id FROM sys_permissions WHERE code=$1 AND deleted_at IS NULL`, code).Scan(&permission); err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO sys_permission_apis(permission_id,method,path,created_at)
				VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING`, permission, api[0], api[1]); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

func (s Store) List(ctx context.Context) (*pb.ModelList, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id,title,revision,published,dirty FROM onto_models ORDER BY (id='plm') DESC, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := &pb.ModelList{}
	for rows.Next() {
		m := new(pb.ModelInfo)
		if err = rows.Scan(&m.Id, &m.Title, &m.Revision, &m.Published, &m.Dirty); err != nil {
			return nil, err
		}
		out.Items = append(out.Items, m)
	}
	return out, rows.Err()
}

func conflict() error {
	return kr.Conflict("STALE_MODEL", "草稿已被更新，请重新加载后再编辑")
}

func invalid(message string) error { return kr.BadRequest("INVALID_MODEL", message) }

func snapshot(ctx context.Context, tx *sql.Tx, id string, version int32) (*pb.ModelSnapshot, error) {
	info := &pb.ModelInfo{}
	var body []byte
	err := tx.QueryRowContext(ctx, `SELECT title,revision,published,dirty,draft FROM onto_models WHERE id=$1`, id).
		Scan(&info.Title, &info.Revision, &info.Published, &info.Dirty, &body)
	if err == nil && version > 0 {
		err = tx.QueryRowContext(ctx, `SELECT title,document FROM onto_model_versions WHERE model_id=$1 AND number=$2`, id, version).
			Scan(&info.Title, &body)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, kr.NotFound("MODEL_NOT_FOUND", "模型或版本不存在")
	}
	if err != nil {
		return nil, err
	}
	info.Id = id
	result := &pb.ModelSnapshot{Info: info, Document: string(body)}
	rows, err := tx.QueryContext(ctx, `SELECT number,note,author,published_at,digest FROM onto_model_versions
		WHERE model_id=$1 ORDER BY number DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		v := &pb.Version{}
		var at time.Time
		if err = rows.Scan(&v.Number, &v.Note, &v.Author, &at, &v.Digest); err != nil {
			return nil, err
		}
		v.Time = at.UTC().Format(time.RFC3339)
		result.History = append(result.History, v)
	}
	return result, rows.Err()
}

func (s Store) Read(ctx context.Context, id string, version int32) (*pb.ModelSnapshot, error) {
	if version < 0 || !validKey(id) {
		return nil, invalid("无效的模型标识或版本")
	}
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	return snapshot(ctx, tx, id, version)
}

// Current never returns an unpublished edit. Until the first release the bundled
// PLM example remains available with its original draft status.
func (s Store) Current(ctx context.Context) (*pb.ModelSnapshot, error) {
	var body []byte
	err := s.DB.QueryRowContext(ctx, `SELECT v.document FROM onto_models m JOIN onto_model_versions v
		ON v.model_id=m.id AND v.number=m.published WHERE m.id='plm'`).Scan(&body)
	if errors.Is(err, sql.ErrNoRows) {
		body = plm.Draft()
	} else if err != nil {
		return nil, err
	}
	return &pb.ModelSnapshot{Document: string(body)}, nil
}

func (s Store) Save(ctx context.Context, req *pb.SaveDraftRequest, actor int64) (*pb.ModelSnapshot, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var revision, published int32
	err = tx.QueryRowContext(ctx, `SELECT revision,published FROM onto_models WHERE id=$1 FOR UPDATE`, req.GetId()).Scan(&revision, &published)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if revision != req.GetRevision() {
		return nil, conflict()
	}
	body, err := compose(req, published+1)
	if err != nil {
		return nil, invalid(err.Error())
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO onto_models(id,title,revision,draft,updated_by)
		VALUES($1,$2,1,$3,$4) ON CONFLICT(id) DO UPDATE SET title=EXCLUDED.title,
		revision=onto_models.revision+1, draft=EXCLUDED.draft, dirty=true, updated_by=$4, updated_at=now()
		WHERE onto_models.revision=$5`, req.Id, strings.TrimSpace(req.Title), body, actor, revision)
	if err != nil {
		return nil, err
	}
	if n, err := res.RowsAffected(); err != nil || n != 1 {
		return nil, conflict()
	}
	out, err := snapshot(ctx, tx, req.Id, 0)
	if err != nil {
		return nil, err
	}
	return out, tx.Commit()
}

func (s Store) Publish(ctx context.Context, req *pb.PublishRequest, actor int64, name string) (*pb.ModelSnapshot, error) {
	note := strings.TrimSpace(req.GetNote())
	if !validLabel(note, 300) || !validKey(req.GetId()) {
		return nil, invalid("请填写 1 至 300 字的发布说明")
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var revision, published int32
	var dirty bool
	var draft []byte
	err = tx.QueryRowContext(ctx, `SELECT revision,published,dirty,draft FROM onto_models WHERE id=$1 FOR UPDATE`, req.Id).
		Scan(&revision, &published, &dirty, &draft)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, kr.NotFound("MODEL_NOT_FOUND", "模型不存在")
	}
	if err != nil {
		return nil, err
	}
	if !dirty || revision != req.Revision {
		return nil, conflict()
	}
	body, err := release(draft, req.Id, published+1)
	if err != nil {
		return nil, invalid(err.Error())
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO onto_model_versions(model_id,number,title,document,digest,note,actor_id,author)
		SELECT id,published+1,title,$2,$3,$4,$5,$6 FROM onto_models WHERE id=$1`,
		req.Id, body, fmt.Sprintf("%x", sha256.Sum256(body)), note, actor, name)
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE onto_models SET revision=revision+1,published=published+1,
		dirty=false,updated_by=$2,updated_at=now() WHERE id=$1`, req.Id, actor); err != nil {
		return nil, err
	}
	out, err := snapshot(ctx, tx, req.Id, 0)
	if err != nil {
		return nil, err
	}
	return out, tx.Commit()
}
