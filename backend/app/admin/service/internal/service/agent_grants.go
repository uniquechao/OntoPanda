package service

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base32"
	"encoding/json"
	"strings"
	"time"

	kr "github.com/go-kratos/kratos/v2/errors"
	pb "go-wind-admin/api/gen/go/agent/service/v1"
	"go-wind-admin/pkg/middleware/auth"
)

type AgentGateway struct {
	DB      *sql.DB
	Tenants auth.TenantAccessChecker
}

const readUsers = "directory.users.read"

func (g AgentGateway) Migrate(ctx context.Context) error {
	_, err := g.DB.ExecContext(ctx, `
CREATE TABLE IF NOT EXISTS onto_agent_grants(
 id text PRIMARY KEY, device_hash text UNIQUE, code_hash text UNIQUE, client text NOT NULL,
 ttl integer NOT NULL, status text NOT NULL, tenant bigint, actor bigint,
 ceiling jsonb, expires timestamptz NOT NULL, last_used timestamptz,
 poll_after timestamptz, created timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS onto_agent_owner ON onto_agent_grants(tenant,actor,created DESC);
CREATE INDEX IF NOT EXISTS onto_agent_expiry ON onto_agent_grants(expires);
CREATE TABLE IF NOT EXISTS onto_agent_tokens(
 token_hash text PRIMARY KEY, grant_id text NOT NULL REFERENCES onto_agent_grants ON DELETE CASCADE,
 broker boolean NOT NULL, expires timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS onto_agent_by_grant ON onto_agent_tokens(grant_id);
CREATE TABLE IF NOT EXISTS onto_agent_events(
 id bigserial PRIMARY KEY, grant_id text NOT NULL, action text NOT NULL, outcome text NOT NULL,
 created timestamptz NOT NULL DEFAULT now());
ALTER TABLE onto_agent_events ADD COLUMN IF NOT EXISTS request_id text;
CREATE INDEX IF NOT EXISTS onto_agent_history ON onto_agent_events(grant_id,created);
`)
	if err != nil {
		return err
	}
	_, err = g.DB.ExecContext(ctx, `WITH first_run AS (
 INSERT INTO onto_migrations(name) VALUES ('agent-grants-v1') ON CONFLICT DO NOTHING RETURNING name),
 api AS (INSERT INTO sys_apis(method,path,operation,module,business_module,status,scope,created_at)
 SELECT 'POST','/admin/v1/agent-grants',$1,'AgentConsentService','SYSTEM','ON','ADMIN',now()
 FROM first_run ON CONFLICT DO NOTHING RETURNING method,path)
 INSERT INTO sys_permission_apis(permission_id,method,path,created_at)
 SELECT p.id,api.method,api.path,now() FROM sys_permissions p CROSS JOIN api
 WHERE p.code='sys:access_backend' AND p.deleted_at IS NULL ON CONFLICT DO NOTHING`, pb.OperationAgentConsentServiceManage)
	return err
}

type ceiling struct {
	Roles []string
	Users map[string]bool
}

func visibleUsers(c catalog, a directoryAccess) map[string]bool {
	ids := map[string]bool{}
	for id, u := range c["users"] {
		if a.allows(c, u, "read") {
			ids[id] = true
		}
	}
	return ids
}

type agentRequestKey struct{}

func recordAgent(ctx context.Context, tx *sql.Tx, id, action, outcome string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO onto_agent_events(grant_id,action,outcome,request_id) VALUES($1,$2,$3,$4)`, id, action, outcome, ctx.Value(agentRequestKey{}))
	return err
}

func revokeGrant(ctx context.Context, tx *sql.Tx, id string) error {
	_, err := tx.ExecContext(ctx, `UPDATE onto_agent_grants SET status='revoked',device_hash=NULL,code_hash=NULL,ceiling=NULL WHERE id=$1`, id)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM onto_agent_tokens WHERE grant_id=$1", id)
	return err
}

// Manage runs only behind the admin authentication and authorization middleware.
// Neither the device nor the CLI can choose the approving identity.
func (g AgentGateway) Manage(ctx context.Context, q *pb.ConsentRequest) (*pb.ConsentResult, error) {
	actor, err := auth.FromContext(ctx)
	if err != nil || actor.GetUserId() <= 0 {
		return nil, denied()
	}
	user, tenant := actor.GetUserId(), actor.GetTenantId()
	tx, err := g.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	result := &pb.ConsentResult{Grants: []*pb.Grant{}}
	switch q.Action {
	case "list":
		rows, e := tx.QueryContext(ctx, `SELECT id,client,ttl,status,expires,last_used FROM onto_agent_grants
 WHERE tenant=$1 AND actor=$2 AND status IN ('active','approved') AND expires>now() ORDER BY created DESC`, tenant, user)
		if e != nil {
			return nil, e
		}
		defer rows.Close()
		for rows.Next() {
			item := &pb.Grant{Scope: readUsers, UserId: did(user), TenantId: did(tenant)}
			var exp time.Time
			var last sql.NullTime
			if e = rows.Scan(&item.Id, &item.Client, &item.Ttl, &item.Status, &exp, &last); e != nil {
				return nil, e
			}
			item.ExpiresAt = exp.UTC().Format(time.RFC3339)
			if last.Valid {
				item.LastUsed = last.Time.UTC().Format(time.RFC3339)
			}
			result.Grants = append(result.Grants, item)
		}
		if e = rows.Err(); e != nil {
			return nil, e
		}
	case "revoke":
		var id string
		if err = tx.QueryRowContext(ctx, `SELECT id FROM onto_agent_grants WHERE id=$1 AND tenant=$2 AND actor=$3 FOR UPDATE`, q.GrantId, tenant, user).Scan(&id); err != nil {
			return nil, missing()
		}
		if err = revokeGrant(ctx, tx, id); err != nil {
			return nil, err
		}
	case "inspect", "approve", "reject":
		code := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(q.Code), "-", ""))
		item := &pb.Grant{Scope: readUsers, Status: "pending", UserId: did(user), TenantId: did(tenant)}
		if len(code) != 10 || tx.QueryRowContext(ctx, `SELECT id,client,ttl FROM onto_agent_grants
 WHERE code_hash=$1 AND status='pending' AND expires>now() FOR UPDATE`, digest(code)).Scan(&item.Id, &item.Client, &item.Ttl) != nil {
			return nil, kr.NotFound("DEVICE_INVALID", "设备码无效或已过期")
		}
		if q.Action == "inspect" {
			result.Grants = append(result.Grants, item)
			return result, tx.Commit()
		}
		if item.Id != q.GrantId {
			return nil, invalid("请先核对设备信息")
		}
		var snapshot []byte
		state := "rejected"
		if q.Action == "approve" {
			c, a, e := directoryContext(ctx, tx, "users", "")
			if e != nil {
				return nil, e
			}
			snapshot, e = json.Marshal(ceiling{actor.GetRoles(), visibleUsers(c, a)})
			if e != nil {
				return nil, e
			}
			state = "approved"
		}
		if _, err = tx.ExecContext(ctx, `UPDATE onto_agent_grants SET status=$2,tenant=$3,actor=$4,ceiling=$5,code_hash=NULL WHERE id=$1`, item.Id, state, tenant, user, stringOrNull(snapshot)); err != nil {
			return nil, err
		}
	default:
		return nil, invalid("未知授权操作")
	}
	if q.Action != "list" {
		if err = recordAgent(ctx, tx, q.GrantId, q.Action, "ok"); err != nil {
			return nil, err
		}
	}
	return result, tx.Commit()
}

func stringOrNull(b []byte) any {
	if b == nil {
		return nil
	}
	return string(b)
}

func deviceCode() string {
	b := make([]byte, 7)
	rand.Read(b)
	return base32.StdEncoding.EncodeToString(b)[:10]
}
