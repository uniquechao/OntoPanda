// Command ontocli exposes the OntoPanda Agent API without admin credentials.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/mattn/go-isatty"
	pb "go-wind-admin/api/gen/go/agent/service/v1"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
)

const origin = "https://onto.panda.chaoa.xyz"
const scope = "directory.users.read"
const usage = `ontocli v1 · OntoPanda
  auth login --device [--client NAME] [--ttl 1h] [--output-file FILE]
  auth whoami | auth status | auth logout
  auth delegate --output-file FILE [--scope directory.users.read] [--ttl 5m] [--watch]
  capabilities | schema directory.searchUsers
  users list [--search NAME] [--limit 20] [--cursor CURSOR]
All commands return JSON. --json is accepted. Device instructions go to stderr.
Automations must set ONTO_TOKEN_FILE to an absolute path. Interactive login uses
the private user config directory by default. Never pass a raw token as an argument.`

type failure struct {
	Code      string `json:"code"`
	Message   string `json:"message"`
	Retryable bool   `json:"retryable"`
	Exit      int    `json:"-"`
}

func (e failure) Error() string { return e.Code }

var invalid = failure{"INVALID_ARGUMENT", "请检查命令参数，运行 ontocli --help 查看用法", false, 2}
var fileError = failure{"CREDENTIAL_FILE", "凭据文件必须是独立的私有普通文件，且当前账号可读写", false, 3}
var network = failure{"UNAVAILABLE", "网关暂时不可用", true, 7}

type client struct {
	base      string
	http      *http.Client
	token     string
	requestID string
}

func (c *client) call(ctx context.Context, path string, in, out proto.Message) error {
	method := "GET"
	var body []byte
	if in != nil {
		method = "POST"
		b, e := protojson.Marshal(in)
		if e != nil {
			return invalid
		}
		body = b
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+"/agent/v1/"+path, bytes.NewReader(body))
	if err != nil {
		return invalid
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		return network
	}
	defer resp.Body.Close()
	c.requestID = resp.Header.Get("X-Request-Id")
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return network
	}
	if resp.StatusCode != 200 {
		var result failure
		json.Unmarshal(data, &result)
		switch resp.StatusCode {
		case 400:
			if result.Code == "AUTHORIZATION_PENDING" {
				return failure{result.Code, "等待用户确认", false, 2}
			}
			return invalid
		case 401:
			return failure{"INVALID_OR_REVOKED", "令牌已失效，请联系授权人", false, 3}
		case 403:
			return failure{"FORBIDDEN", "授权被拒绝或当前权限不足", false, 4}
		case 429:
			return failure{"SLOW_DOWN", "请求过于频繁，请稍后重试", true, 6}
		default:
			return network
		}
	}
	if protojson.Unmarshal(data, out) != nil {
		return network
	}
	return nil
}

type credential struct {
	Origin string
	Token  string
}

func (c *client) load(path string) error {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 2048 {
		return fileError
	}
	f, err := os.Open(path)
	if err != nil {
		return fileError
	}
	defer f.Close()
	current, err := f.Stat()
	if err != nil || !os.SameFile(info, current) {
		return fileError
	}
	var cfg credential
	if json.NewDecoder(io.LimitReader(f, 2048)).Decode(&cfg) != nil || cfg.Origin != c.base || !strings.HasPrefix(cfg.Token, "op1_") || len(cfg.Token) != 56 {
		return fileError
	}
	c.token = cfg.Token
	return nil
}

func (c *client) save(path, token string, replace bool) error {
	dir := filepath.Dir(path)
	if !filepath.IsAbs(path) || os.MkdirAll(dir, 0700) != nil {
		return fileError
	}
	st, err := os.Lstat(dir)
	if err != nil || !st.IsDir() || st.Mode().Perm()&0022 != 0 {
		return fileError
	}
	tmp, err := os.CreateTemp(dir, ".ontocli-*")
	if err != nil {
		return fileError
	}
	defer os.Remove(tmp.Name())
	err = json.NewEncoder(tmp).Encode(credential{c.base, token})
	if tmp.Close() != nil || err != nil {
		return fileError
	}
	if replace {
		err = os.Rename(tmp.Name(), path)
	} else {
		err = os.Link(tmp.Name(), path)
	}
	if err != nil {
		return fileError
	}
	return nil
}

func pause(ctx context.Context, d time.Duration) bool {
	select {
	case <-ctx.Done():
		return false
	case <-time.After(d):
		return true
	}
}

func (c *client) login(ctx context.Context, label, path string, ttl time.Duration) (proto.Message, error) {
	if ttl < time.Minute || ttl > time.Hour {
		return nil, invalid
	}
	challenge := new(pb.Challenge)
	if err := c.call(ctx, "auth/device", &pb.DeviceRequest{Client: label, Ttl: int32(ttl / time.Second), Scope: scope}, challenge); err != nil {
		return nil, err
	}
	fmt.Fprintf(os.Stderr, "打开 %s/，登录后点击顶栏「Agent 授权」，核对客户端 %s 并输入设备码 %s（5 分钟有效）。\n", c.base, label, challenge.UserCode)
	end := time.Now().Add(time.Duration(challenge.ExpiresIn) * time.Second)
	wait := time.Duration(challenge.Interval) * time.Second
	for time.Now().Before(end) && pause(ctx, wait) {
		result := new(pb.Credential)
		err := c.call(ctx, "auth/token", &pb.ExchangeRequest{DeviceCode: challenge.DeviceCode}, result)
		if err == nil {
			if err = c.save(path, result.AccessToken, false); err != nil {
				c.token = result.AccessToken
				_ = c.call(ctx, "auth/revoke", &pb.Empty{}, &pb.Empty{})
				return nil, err
			}
			return result.Grant, nil
		}
		if err.Error() == "SLOW_DOWN" {
			wait += 5 * time.Second
			continue
		}
		if err.Error() != "AUTHORIZATION_PENDING" {
			return nil, err
		}
	}
	return nil, failure{"DEVICE_EXPIRED", "登录已取消或设备码已过期", false, 3}
}

func (c *client) delegate(ctx context.Context, path string, ttl time.Duration, watch bool) (proto.Message, error) {
	if !filepath.IsAbs(path) || ttl < time.Second || ttl > 5*time.Minute || watch && ttl < 30*time.Second {
		return nil, invalid
	}
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		return nil, fileError
	}
	var last string
	revoke := func(tok string) {
		if tok == "" {
			return
		}
		child := *c
		child.token = tok
		_ = child.call(context.Background(), "auth/revoke", &pb.Empty{}, &pb.Empty{})
	}
	if watch {
		defer func() {
			if last != "" {
				revoke(last)
				os.Remove(path)
			}
		}()
	}
	for {
		result := new(pb.Credential)
		err := c.call(ctx, "auth/delegate", &pb.DelegateRequest{Scope: scope, Ttl: int32(ttl / time.Second)}, result)
		if err != nil {
			return nil, err
		}
		if err = c.save(path, result.AccessToken, last != ""); err != nil {
			revoke(result.AccessToken)
			return nil, err
		}
		if !watch {
			return result.Grant, nil
		}
		revoke(last)
		last = result.AccessToken
		if result.Grant.Ttl < 30 {
			pause(ctx, time.Duration(result.Grant.Ttl)*time.Second)
			return &pb.Empty{}, nil
		}
		if !pause(ctx, time.Duration(result.Grant.Ttl)*time.Second*3/4) {
			return &pb.Empty{}, nil
		}
	}
}

func (c *client) run(ctx context.Context, args []string) (proto.Message, error) {
	words := args
	if len(words) == 0 {
		return nil, invalid
	}
	cmd := words[0]
	words = words[1:]
	if cmd != "capabilities" {
		if len(words) == 0 {
			return nil, invalid
		}
		cmd += " " + words[0]
		words = words[1:]
	}
	fs := flag.NewFlagSet("ontocli", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	fs.Bool("json", true, "machine-readable output")
	var dest, label, permission, query, cursor string
	var login, watch bool
	var ttl time.Duration
	var limit int
	switch cmd {
	case "auth login":
		fs.BoolVar(&login, "device", false, "")
		fs.StringVar(&dest, "output-file", "", "")
		fs.StringVar(&label, "client", "ontocli", "")
		fs.DurationVar(&ttl, "ttl", time.Hour, "")
	case "auth delegate":
		fs.StringVar(&permission, "scope", scope, "")
		fs.StringVar(&dest, "output-file", "", "")
		fs.DurationVar(&ttl, "ttl", 5*time.Minute, "")
		fs.BoolVar(&watch, "watch", false, "")
	case "users list":
		fs.StringVar(&query, "search", "", "")
		fs.IntVar(&limit, "limit", 20, "")
		fs.StringVar(&cursor, "cursor", "", "")
	case "auth whoami", "auth status", "auth logout", "capabilities", "schema directory.searchUsers":
	default:
		return nil, invalid
	}
	if fs.Parse(words) != nil || fs.NArg() != 0 {
		return nil, invalid
	}
	path, defined := os.LookupEnv("ONTO_TOKEN_FILE")
	if defined && !filepath.IsAbs(path) {
		return nil, fileError
	}
	if !defined {
		root, e := os.UserConfigDir()
		if e != nil {
			return nil, fileError
		}
		path = filepath.Join(root, "ontocli", "session.json")
		if cmd != "auth login" {
			if !isatty.IsTerminal(os.Stdin.Fd()) {
				return nil, fileError
			}
		}
	}
	if cmd == "auth login" {
		if !login || defined {
			return nil, invalid
		}
		if dest != "" {
			path = dest
		}
		if _, e := os.Lstat(path); !filepath.IsAbs(path) || !os.IsNotExist(e) {
			return nil, fileError
		}
		return c.login(ctx, label, path, ttl)
	}
	if err := c.load(path); err != nil {
		return nil, err
	}
	switch cmd {
	case "auth logout":
		if err := c.call(ctx, "auth/revoke", &pb.Empty{}, &pb.Empty{}); err != nil {
			var f failure
			if !errors.As(err, &f) || f.Exit != 3 {
				return nil, err
			}
		}
		if os.Remove(path) != nil {
			return nil, failure{"LOCAL_CLEANUP", "服务端凭据已失效，本地只读文件需由宿主清理", false, 1}
		}
		return &pb.Empty{}, nil
	case "auth delegate":
		if permission != scope {
			return nil, invalid
		}
		return c.delegate(ctx, dest, ttl, watch)
	case "auth whoami", "auth status":
		out := new(pb.Grant)
		return out, c.call(ctx, "me", nil, out)
	case "capabilities", "schema directory.searchUsers":
		out := new(pb.Catalog)
		if err := c.call(ctx, "tools", nil, out); err != nil {
			return nil, err
		}
		if cmd == "capabilities" {
			return out, nil
		}
		for _, tool := range out.Tools {
			if tool.Name == "directory.searchUsers" {
				return tool, nil
			}
		}
		return nil, failure{"FORBIDDEN", "工具不可用", false, 4}
	case "users list":
		if limit < 1 || limit > 100 {
			return nil, invalid
		}
		out := new(pb.Page)
		return out, c.call(ctx, "tools/directory.searchUsers/invoke", &pb.Query{Search: query, Limit: int32(limit), Cursor: cursor}, out)
	}
	return nil, invalid
}

func main() {
	if len(os.Args) == 1 || os.Args[1] == "--help" {
		fmt.Println(usage)
		return
	}
	if os.Args[1] == "--version" {
		fmt.Println("ontocli 0.1.0")
		return
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	c := client{base: origin, http: &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	result, err := c.run(ctx, os.Args[1:])
	output := map[string]any{"apiVersion": "v1", "ok": err == nil, "requestId": c.requestID}
	exit := 0
	if err != nil {
		detail := failure{"FAILED", "操作失败", false, 1}
		errors.As(err, &detail)
		output["error"] = detail
		exit = detail.Exit
	} else {
		b, _ := (protojson.MarshalOptions{EmitUnpopulated: true}).Marshal(result)
		output["data"] = json.RawMessage(b)
	}
	json.NewEncoder(os.Stdout).Encode(output)
	os.Exit(exit)
}
