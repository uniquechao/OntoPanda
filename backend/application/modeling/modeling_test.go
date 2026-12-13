package modeling

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"

	kr "github.com/go-kratos/kratos/v2/errors"
	_ "github.com/lib/pq"

	pb "go-wind-admin/api/gen/go/modeling/service/v1"
	"go-wind-admin/domains/plm"
)

func plmInput(t *testing.T) *pb.SaveDraftRequest {
	t.Helper()
	var doc struct {
		Types map[string]struct {
			Name   string
			Fields map[string]string
		}
		Links map[string]struct{ From, To string }
	}
	if err := json.Unmarshal(plm.Draft(), &doc); err != nil {
		t.Fatal(err)
	}
	req := &pb.SaveDraftRequest{Id: "plm", Title: "工程模型", Revision: 1}
	for k, v := range doc.Types {
		obj := &pb.ObjectType{Key: k, Name: v.Name}
		for key, kind := range v.Fields {
			obj.Fields = append(obj.Fields, &pb.Attribute{Key: key, Kind: strings.TrimSuffix(kind, "?"), Optional: strings.HasSuffix(kind, "?")})
		}
		req.Types = append(req.Types, obj)
	}
	for k, v := range doc.Links {
		req.Links = append(req.Links, &pb.Link{Key: k, Name: k, Source: v.From, Target: v.To})
	}
	return req
}

func TestGraphEditing(t *testing.T) {
	req := plmInput(t)
	body, err := compose(req, 1)
	if err != nil || !strings.Contains(string(body), "paths") || !strings.Contains(string(body), "aliases") {
		t.Fatalf("domain extensions lost: %v", err)
	}
	if _, err = release(body, "plm", 2); err == nil {
		t.Fatal("accepted inconsistent version")
	}
	for _, change := range []func(*pb.SaveDraftRequest){
		func(r *pb.SaveDraftRequest) { r.Types = append(r.Types, r.Types[0]) },
		func(r *pb.SaveDraftRequest) { r.Links = r.Links[1:] },
		func(r *pb.SaveDraftRequest) { r.Links[0].Source = "Missing" },
		func(r *pb.SaveDraftRequest) { r.Types = r.Types[1:] },
		func(r *pb.SaveDraftRequest) {
			r.Types[0].Fields = append(r.Types[0].Fields, &pb.Attribute{Key: "id", Kind: "date"})
		},
		func(r *pb.SaveDraftRequest) {
			for _, obj := range r.Types {
				if obj.Key == "Part" {
					obj.Fields = nil
				}
			}
		},
	} {
		input := plmInput(t)
		change(input)
		if _, err := compose(input, 1); err == nil {
			t.Fatal("accepted invalid graph")
		}
	}
}

func TestPostgresVersionLifecycle(t *testing.T) {
	if os.Getenv("ONTO_TEST_PG") != "1" {
		t.Skip("requires isolated PostgreSQL sidecar")
	}
	db, err := sql.Open("postgres", "postgres://postgres@127.0.0.1:5432/ontopanda_test?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := context.Background()
	s := Store{DB: db}
	if _, err = db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO onto_models(id,title,revision,draft,updated_by) VALUES('plm','PLM',1,$1,0)`, plm.Draft()); err != nil {
		t.Fatal(err)
	}
	req := plmInput(t)
	result := make(chan error, 2)
	for range 2 {
		go func() {
			_, err := s.Save(ctx, req, 1)
			result <- err
		}()
	}
	a, b := <-result, <-result
	if a == nil {
		a, b = b, a
	}
	if b != nil || kr.Code(a) != 409 {
		t.Fatalf("expected exactly one writer to succeed: %v, %v", a, b)
	}
	current, err := s.Current(ctx)
	if err != nil || current.Document != string(plm.Draft()) {
		t.Fatalf("draft leaked: %v", err)
	}
	pub := &pb.PublishRequest{Id: "plm", Revision: 2, Note: "首版"}
	first, err := s.Publish(ctx, pub, 1, "tester")
	if err != nil || first.Info.Dirty || first.Info.Published != 1 || len(first.History) != 1 {
		t.Fatalf("first publish: %v", err)
	}
	pub.Revision = 3
	if _, err = s.Publish(ctx, pub, 1, "tester"); kr.Code(err) != 409 {
		t.Fatal("accepted duplicate publish")
	}
	v1, err := s.Current(ctx)
	if err != nil || fmt.Sprintf("%x", sha256.Sum256([]byte(v1.Document))) != first.History[0].Digest {
		t.Fatalf("wrong snapshot digest: %v", err)
	}
	req.Title, req.Revision = "第二版", 3
	if _, err = s.Save(ctx, req, 1); err != nil {
		t.Fatal(err)
	}
	current, err = s.Current(ctx)
	if err != nil || current.Document != v1.Document {
		t.Fatal("unpublished edits exposed")
	}
	pub.Note, pub.Revision = "二版", 4
	second, err := s.Publish(ctx, pub, 1, "tester")
	if err != nil || len(second.History) != 2 || second.History[0].Number != 2 {
		t.Fatalf("second publish: %v", err)
	}
	old, err := s.Read(ctx, "plm", 1)
	if err != nil || old.Document != v1.Document || old.Info.Title != "工程模型" {
		t.Fatalf("history changed: %v", err)
	}
	custom := &pb.SaveDraftRequest{Id: "Project", Title: "项目", Types: []*pb.ObjectType{{Key: "Task", Name: "任务"}}}
	if _, err = s.Save(ctx, custom, 1); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Save(ctx, custom, 1); kr.Code(err) != 409 {
		t.Fatal("overwrote existing model")
	}
	list, err := s.List(ctx)
	if err != nil || len(list.Items) != 2 {
		t.Fatalf("model catalog: %v", err)
	}
}
