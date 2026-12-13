package service

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	pb "go-wind-admin/api/gen/go/agent/service/v1"
	authpb "go-wind-admin/api/gen/go/authentication/service/v1"
	"go-wind-admin/pkg/middleware/auth"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
)

const gatewayRoot = "/agent/v1/"
const userTool = "directory.searchUsers"

var clientLabel = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$`)

type agentError struct {
	status int
	code   string
}

func (e agentError) Error() string { return e.code }

var badInput = agentError{400, "INVALID_ARGUMENT"}
var expired = agentError{401, "INVALID_OR_REVOKED"}
var forbidden = agentError{403, "FORBIDDEN"}

type agentSession struct {
	grant   *pb.Grant
	expires time.Time
	ceiling ceiling
	broker  bool
	people  []*pb.User
	binding string
}

type agentTool struct {
	definition *pb.Tool
	invoke     func(*agentSession, *pb.Query) (proto.Message, error)
}

var registry = map[string]agentTool{
	userTool: {&pb.Tool{Name: userTool, Scope: readUsers, Description: "按姓名搜索授权范围内的员工，仅返回编号和姓名",
		InputSchema:  `{"type":"object","properties":{"search":{"type":"string","maxLength":100},"limit":{"type":"integer","minimum":1,"maximum":100,"default":20},"cursor":{"type":"string"}},"additionalProperties":false}`,
		OutputSchema: `{"type":"object","properties":{"items":{"type":"array","items":{"type":"object","properties":{"id":{"type":"string"},"name":{"type":"string"}}}},"nextCursor":{"type":"string"}}}`}, searchPeople},
}

func searchPeople(s *agentSession, q *pb.Query) (proto.Message, error) {
	if q.Limit == 0 {
		q.Limit = 20
	}
	if q.Limit < 1 || q.Limit > 100 || len([]rune(q.Search)) > 100 {
		return nil, badInput
	}
	page := &pb.Page{Items: []*pb.User{}}
	after := q.Cursor == ""
	key := strings.ToLower(strings.TrimSpace(q.Search))
	cursor := func(id string) string { return digest([]string{s.binding, userTool, key, id}) }
	for _, u := range s.people {
		if !strings.Contains(strings.ToLower(u.Name), key) {
			continue
		}
		if !after {
			after = q.Cursor == cursor(u.Id)
			continue
		}
		if len(page.Items) == int(q.Limit) {
			page.NextCursor = cursor(page.Items[len(page.Items)-1].Id)
			break
		}
		page.Items = append(page.Items, u)
	}
	if !after {
		return nil, badInput
	}
	return page, nil
}

func (g AgentGateway) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	requestID := rand.Text()
	w.Header().Set("X-Request-Id", requestID)
	r = r.WithContext(context.WithValue(r.Context(), agentRequestKey{}, requestID))
	result, err := g.dispatch(r)
	if err == nil {
		data, e := (protojson.MarshalOptions{EmitUnpopulated: true}).Marshal(result)
		if e == nil {
			w.Write(data)
			return
		}
	}
	failure := agentError{503, "UNAVAILABLE"}
	var known agentError
	if errors.As(err, &known) {
		failure = known
	}
	w.WriteHeader(failure.status)
	json.NewEncoder(w).Encode(map[string]string{"code": failure.code})
}

func decodeAgent(r *http.Request, dst proto.Message) error {
	if strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]) != "application/json" {
		return badInput
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, 8193))
	if err != nil || len(data) > 8192 || protojson.Unmarshal(data, dst) != nil {
		return badInput
	}
	return nil
}

func (g AgentGateway) dispatch(r *http.Request) (proto.Message, error) {
	ctx := r.Context()
	path := strings.TrimPrefix(r.URL.Path, gatewayRoot)
	if path == r.URL.Path || r.URL.RawQuery != "" {
		return nil, badInput
	}
	if r.Method == "POST" && path == "auth/device" {
		q := new(pb.DeviceRequest)
		if decodeAgent(r, q) != nil || !clientLabel.MatchString(q.Client) || q.Scope != readUsers || q.Ttl < 60 || q.Ttl > 3600 {
			return nil, badInput
		}
		return g.device(ctx, q)
	}
	if r.Method == "POST" && path == "auth/token" {
		q := new(pb.ExchangeRequest)
		if decodeAgent(r, q) != nil || len(q.DeviceCode) < 26 {
			return nil, badInput
		}
		return g.exchange(ctx, q.DeviceCode)
	}
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer op1_")
	if !ok || len(token) != 52 || len(r.Header.Values("Authorization")) != 1 {
		return nil, expired
	}
	tx, err := g.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	s := &agentSession{grant: &pb.Grant{Scope: readUsers, Status: "active"}, binding: digest("op1_" + token)}
	var snapshot []byte
	var actor, tenant int64
	err = tx.QueryRowContext(ctx, `SELECT g.id,g.client,g.actor,g.tenant,g.ceiling,t.broker,least(t.expires,g.expires)
 FROM onto_agent_tokens t JOIN onto_agent_grants g ON t.grant_id=g.id
 WHERE token_hash=$1 AND status='active' AND g.expires>clock_timestamp() AND t.expires>clock_timestamp() FOR UPDATE OF g`, s.binding).
		Scan(&s.grant.Id, &s.grant.Client, &actor, &tenant, &snapshot, &s.broker, &s.expires)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, expired
	}
	if err != nil {
		return nil, err
	}
	s.grant.UserId, s.grant.TenantId = did(actor), did(tenant)
	s.grant.ExpiresAt = s.expires.UTC().Format(time.RFC3339)
	s.grant.Ttl = int32(time.Until(s.expires).Round(time.Second) / time.Second)
	if json.Unmarshal(snapshot, &s.ceiling) != nil {
		return nil, forbidden
	}
	action := "invalid"
	var result proto.Message
	if path == "auth/revoke" && r.Method == "POST" {
		action = "revoke"
		if decodeAgent(r, &pb.Empty{}) != nil {
			return nil, badInput
		}
		if s.broker {
			err = revokeGrant(ctx, tx, s.grant.Id)
		} else {
			_, err = tx.ExecContext(ctx, "DELETE FROM onto_agent_tokens WHERE token_hash=$1", s.binding)
		}
		result = &pb.Empty{}
	} else {
		err = g.authorize(ctx, tx, s, actor, tenant)
		if err == nil {
			result, action, err = s.invoke(ctx, tx, r, path)
		} else {
			action = "authorize"
		}
	}
	if err != nil {
		tx.Rollback()
		_, auditErr := g.DB.ExecContext(ctx, `INSERT INTO onto_agent_events(grant_id,action,outcome,request_id) VALUES($1,$2,'denied',$3)`, s.grant.Id, action, ctx.Value(agentRequestKey{}))
		if auditErr != nil {
			return nil, auditErr
		}
		return nil, err
	}
	if err = recordAgent(ctx, tx, s.grant.Id, action, "ok"); err != nil {
		return nil, err
	}
	if time.Now().After(s.expires) {
		return nil, expired
	}
	if _, err = tx.ExecContext(ctx, "UPDATE onto_agent_grants SET last_used=now() WHERE id=$1", s.grant.Id); err != nil {
		return nil, err
	}
	return result, tx.Commit()
}

func (g AgentGateway) authorize(ctx context.Context, tx *sql.Tx, s *agentSession, actor, tenant int64) error {
	if tenant > 0 && (g.Tenants == nil || g.Tenants.CheckTenantAccess(ctx, tenant, "/admin/v1/directory", "GET") != nil) {
		return forbidden
	}
	ctx = auth.NewContext(ctx, &authpb.UserTokenPayload{UserId: actor, TenantId: &tenant, Roles: s.ceiling.Roles})
	c, a, err := directoryContext(ctx, tx, "users", "")
	if err != nil {
		return forbidden
	}
	if !a.admin {
		backend := false
		for _, id := range a.me.Roles {
			role := c["roles"][id]
			if role == nil || role.Status != "ON" {
				continue
			}
			for _, pid := range role.Permissions {
				p := c["permissions"][pid]
				if p != nil && p.Status == "ON" && p.Code == "sys:access_backend" {
					backend = true
				}
			}
		}
		if backend {
			err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM sys_permission_apis b
 JOIN sys_permissions p ON p.id=b.permission_id
 JOIN sys_apis a ON a.method=b.method AND a.path=b.path
 WHERE p.code='sys:access_backend' AND p.status='ON' AND a.status='ON'
 AND b.method='GET' AND b.path='/admin/v1/directory'
 AND b.deleted_at IS NULL AND a.deleted_at IS NULL AND p.deleted_at IS NULL)`).Scan(&backend)
			if err != nil {
				return err
			}
		}
		if !backend {
			return forbidden
		}
	}
	for id, u := range c["users"] {
		if s.ceiling.Users[id] && a.allows(c, u, "read") {
			s.people = append(s.people, &pb.User{Id: id, Name: u.Name})
		}
	}
	sort.Slice(s.people, func(i, j int) bool { return number(s.people[i].Id) < number(s.people[j].Id) })
	return nil
}

func (s *agentSession) invoke(ctx context.Context, tx *sql.Tx, r *http.Request, path string) (proto.Message, string, error) {
	switch r.Method + " " + path {
	case "GET me":
		return s.grant, "me", nil
	case "GET tools":
		out := &pb.Catalog{}
		for _, t := range registry {
			if t.definition.Scope == s.grant.Scope {
				out.Tools = append(out.Tools, t.definition)
			}
		}
		return out, "tools", nil
	case "POST auth/delegate":
		if !s.broker {
			return nil, "delegate", forbidden
		}
		q := new(pb.DelegateRequest)
		if decodeAgent(r, q) != nil || q.Scope != s.grant.Scope || q.Ttl < 1 || q.Ttl > 300 {
			return nil, "delegate", badInput
		}
		exp := time.Now().Add(time.Duration(q.Ttl) * time.Second)
		if exp.After(s.expires) {
			exp = s.expires
		}
		cred, err := issue(ctx, tx, s.grant, false, exp)
		return cred, "delegate", err
	}
	parts := strings.Split(path, "/")
	if r.Method != "POST" || len(parts) != 3 || parts[0] != "tools" || parts[2] != "invoke" {
		return nil, "invalid", agentError{404, "NOT_FOUND"}
	}
	t, ok := registry[parts[1]]
	if !ok || t.definition.Scope != s.grant.Scope {
		return nil, "invalid", forbidden
	}
	q := new(pb.Query)
	if decodeAgent(r, q) != nil || q.Name != "" {
		return nil, parts[1], badInput
	}
	result, err := t.invoke(s, q)
	return result, parts[1], err
}

func (g AgentGateway) device(ctx context.Context, q *pb.DeviceRequest) (proto.Message, error) {
	// Bound storage for abandoned devices. Retain approved grant metadata for audit.
	_, err := g.DB.ExecContext(ctx, `DELETE FROM onto_agent_grants WHERE actor IS NULL AND expires<=now();
 DELETE FROM onto_agent_tokens WHERE expires<=now();
 UPDATE onto_agent_grants SET ceiling=NULL,code_hash=NULL,device_hash=NULL,status='expired'
 WHERE expires<=now() AND (ceiling IS NOT NULL OR device_hash IS NOT NULL)`)
	if err != nil {
		return nil, err
	}
	code, secret := deviceCode(), rand.Text()+rand.Text()
	_, err = g.DB.ExecContext(ctx, `INSERT INTO onto_agent_grants(id,device_hash,code_hash,client,ttl,status,expires)
 VALUES($1,$2,$3,$4,$5,'pending',now()+interval '5 minutes')`, rand.Text(), digest(secret), digest(code), q.Client, q.Ttl)
	if err != nil {
		return nil, err
	}
	return &pb.Challenge{DeviceCode: secret, UserCode: code[:5] + "-" + code[5:], ExpiresIn: 300, Interval: 3}, nil
}

func (g AgentGateway) exchange(ctx context.Context, secret string) (proto.Message, error) {
	tx, err := g.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	grant := &pb.Grant{Scope: readUsers}
	var slow bool
	err = tx.QueryRowContext(ctx, `SELECT id,client,ttl,status,coalesce(poll_after>now(),false),coalesce(actor,0),coalesce(tenant,0)
 FROM onto_agent_grants WHERE device_hash=$1 AND expires>now() FOR UPDATE`, digest(secret)).
		Scan(&grant.Id, &grant.Client, &grant.Ttl, &grant.Status, &slow, &grant.UserId, &grant.TenantId)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, expired
	}
	if err != nil {
		return nil, err
	}
	if slow {
		return nil, agentError{429, "SLOW_DOWN"}
	}
	if grant.Status == "pending" {
		if _, err = tx.ExecContext(ctx, "UPDATE onto_agent_grants SET poll_after=now()+interval '3 seconds' WHERE id=$1", grant.Id); err != nil {
			return nil, err
		}
		if err = tx.Commit(); err != nil {
			return nil, err
		}
		return nil, agentError{400, "AUTHORIZATION_PENDING"}
	}
	if grant.Status != "approved" {
		return nil, forbidden
	}
	grant.Status = "active"
	exp := time.Now().Add(time.Duration(grant.Ttl) * time.Second)
	_, err = tx.ExecContext(ctx, `UPDATE onto_agent_grants SET status='active',device_hash=NULL,expires=$2 WHERE id=$1`, grant.Id, exp)
	if err != nil {
		return nil, err
	}
	cred, err := issue(ctx, tx, grant, true, exp)
	if err != nil {
		return nil, err
	}
	if err = recordAgent(ctx, tx, grant.Id, "exchange", "ok"); err != nil {
		return nil, err
	}
	return cred, tx.Commit()
}

func issue(ctx context.Context, tx *sql.Tx, grant *pb.Grant, broker bool, exp time.Time) (*pb.Credential, error) {
	tok := "op1_" + rand.Text() + rand.Text()
	_, err := tx.ExecContext(ctx, `INSERT INTO onto_agent_tokens(token_hash,grant_id,broker,expires) VALUES($1,$2,$3,$4)`, digest(tok), grant.Id, broker, exp)
	if err != nil {
		return nil, err
	}
	grant.ExpiresAt = exp.UTC().Format(time.RFC3339)
	grant.Ttl = int32(time.Until(exp).Round(time.Second) / time.Second)
	return &pb.Credential{AccessToken: tok, Grant: grant}, nil
}
