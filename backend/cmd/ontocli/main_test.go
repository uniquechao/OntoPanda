package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestCredentialBoundary(t *testing.T) {
	root := t.TempDir()
	token := "op1_" + strings.Repeat("x", 52)
	c := client{base: origin}
	path := filepath.Join(root, "session")
	require.NoError(t, c.save(path, token, false))
	require.Error(t, c.save(path, token, false))
	require.NoError(t, c.load(path))
	require.Equal(t, token, c.token)
	c.base = "https://different.invalid"
	require.Error(t, c.load(path))
	c.base = origin
	require.NoError(t, os.Symlink(path, path+".link"))
	require.Error(t, c.load(path+".link"))
	require.NoError(t, os.Chmod(path, 0644))
	require.Error(t, c.load(path))
	t.Setenv("ONTO_TOKEN_FILE", "")
	_, err := c.run(context.Background(), []string{"auth", "whoami", "--json"})
	require.ErrorIs(t, err, fileError)
}

func TestCommandAllowlist(t *testing.T) {
	var calls int
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/agent/v1/tools/directory.searchUsers/invoke" || r.Method != "POST" || !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer op1_") {
			w.WriteHeader(403)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"items":[{"id":"3","name":"Example"}]}`))
	}))
	defer s.Close()
	c := client{base: s.URL, http: s.Client()}
	path := filepath.Join(t.TempDir(), "token")
	require.NoError(t, c.save(path, "op1_"+strings.Repeat("x", 52), false))
	t.Setenv("ONTO_TOKEN_FILE", path)
	for _, args := range [][]string{
		{"users", "list", "--tenant", "8"}, {"users", "list", "--limit", "101"},
		{"auth", "delegate", "--scope", "admin"}, {"users", "delete", "--yes"},
	} {
		_, err := c.run(context.Background(), args)
		require.ErrorIs(t, err, invalid)
	}
	_, err := c.run(context.Background(), []string{"users", "list", "--limit", "1", "--json"})
	require.NoError(t, err)
	require.Equal(t, 1, calls)
}
