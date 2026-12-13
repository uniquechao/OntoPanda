package modeling

import (
	"context"
	"database/sql"
	"os"
	"testing"

	kr "github.com/go-kratos/kratos/v2/errors"

	pb "go-wind-admin/api/gen/go/modeling/service/v1"
)

func TestAttributeTypes(t *testing.T) {
	def := definition{Fields: map[string]string{
		"date": "date", "deadline": "instant?", "done": "boolean?", "qty": "integer?", "note": "string?",
	}}
	for _, bad := range []string{
		`{}`, `{"date":"2023-02-29"}`, `{"date":"2024-01-01","date":"2024-01-01"}`,
		`{"date":"2024-01-01","done":0}`, `{"date":"2024-01-01","qty":1.5}`,
		`{"date":"2024-01-01","qty":9007199254740992}`, `{"date":"2024-01-01","deadline":"2024-01-01"}`,
		`{"date":"2024-01-01","extra":true}`, `{"date":"2024-01-01","note":" "}`,
		`{"date":"2024-01-01"}[]`, `null`, `{"date":"2024-01-01","done":null}`,
	} {
		if err := def.validate(bad); err == nil {
			t.Fatalf("accepted %s", bad)
		}
	}
	if err := def.validate(`{"date":"2024-02-29","done":false,"qty":0,"deadline":"2024-02-29T18:00:00+08:00"}`); err != nil {
		t.Fatal(err)
	}
	role := definition{Fields: map[string]string{"role": "string"}, AllowedRoles: []string{"old", "proposed"}}
	if role.validate(`{"role":"invalid"}`) == nil || role.validate(`{"role":"old"}`) != nil {
		t.Fatal("relationship roles ignored")
	}
}

func TestInstanceGraphLifecycle(t *testing.T) {
	if os.Getenv("ONTO_TEST_PG") != "1" {
		t.Skip("requires isolated PostgreSQL sidecar")
	}
	db, err := sql.Open("postgres", "postgres://postgres@127.0.0.1:5432/ontopanda_test?sslmode=disable&search_path=graph_test")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("CREATE SCHEMA graph_test;" + schema); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	s := Store{DB: db}
	req := &pb.SaveDraftRequest{Id: "Hub", Title: "协作", Types: []*pb.ObjectType{
		{Key: "Project", Name: "项目"},
		{Key: "Task", Name: "任务", Fields: []*pb.Attribute{{Key: "done", Kind: "boolean"}}},
	}, Links: []*pb.Link{{Key: "contains", Name: "包含", Source: "Project", Target: "Task"}}}
	publish := func(rev int32) {
		t.Helper()
		req.Revision = rev
		if _, err = s.Save(ctx, req, 1); err != nil {
			t.Fatal(err)
		}
		if _, err = s.Publish(ctx, &pb.PublishRequest{Id: req.Id, Revision: rev + 1, Note: "release"}, 1, "tester"); err != nil {
			t.Fatal(err)
		}
	}
	check := func(status int, err error) {
		t.Helper()
		if (status == 200 && err != nil) || (status != 200 && kr.Code(err) != status) {
			t.Fatalf("expected status %d, got %v", status, err)
		}
	}
	query := &pb.GraphQuery{Id: req.Id, Version: 1}
	_, err = s.InstanceGraph(ctx, query)
	check(404, err)
	publish(0)
	save := func(key, kind, fields string, rev int32, status int) {
		t.Helper()
		_, err := s.SaveInstance(ctx, &pb.SaveInstanceRequest{Id: req.Id, Version: 1, Node: &pb.Instance{
			Key: key, Kind: kind, Title: "标题", Attributes: fields, Revision: rev,
		}}, 1)
		check(status, err)
	}
	save("P-1", "Project", "{}", 0, 200)
	save("P-2", "Project", "{}", 0, 200)
	save("T-1", "Task", "{}", 0, 400)
	save("T-1", "Task", `{"done":false}`, 0, 200)
	save("T-1", "Task", `{"done":true}`, 1, 200)
	save("T-1", "Task", `{"done":false}`, 1, 409)
	save("T-1", "Project", "{}", 2, 409)
	edge := &pb.ConnectRequest{Id: req.Id, Version: 1, Kind: "contains", Source: "T-1", Target: "P-1", Attributes: "{}"}
	_, err = s.Connect(ctx, edge, 1)
	check(400, err)
	edge.Source, edge.Target = edge.Target, edge.Source
	view, err := s.Connect(ctx, edge, 1)
	check(200, err)
	if len(view.Edges) != 1 || len(view.Nodes) != 3 {
		t.Fatal("unexpected graph size")
	}
	_, err = s.Connect(ctx, edge, 1)
	check(409, err)
	dis := &pb.DisconnectRequest{Id: req.Id, Version: 1, Ref: view.Edges[0].Ref}
	_, err = s.Disconnect(ctx, dis, 2)
	check(200, err)
	_, err = s.Connect(ctx, edge, 2)
	check(200, err)
	_, err = s.Disconnect(ctx, dis, 1)
	check(409, err)
	publish(2)
	save("P-3", "Project", "{}", 0, 409)
	for _, focus := range []string{"T-1", "P-1"} {
		query.Focus = focus
		old, err := s.InstanceGraph(ctx, query)
		check(200, err)
		if old.Writable || len(old.Nodes) != 2 || len(old.Edges) != 1 {
			t.Fatal("incorrect neighborhood")
		}
	}
	query.Focus, query.Version = "", 2
	latest, err := s.InstanceGraph(ctx, query)
	check(200, err)
	if !latest.Writable || len(latest.Nodes) != 0 {
		t.Fatal("version isolation failed")
	}
	edge.Version = 2
	_, err = s.Connect(ctx, edge, 1)
	check(400, err)
}
