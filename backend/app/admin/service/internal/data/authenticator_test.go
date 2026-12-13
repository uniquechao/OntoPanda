package data

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"strings"
	"testing"
	"time"

	"google.golang.org/protobuf/types/known/durationpb"

	conf "github.com/tx7do/kratos-bootstrap/api/gen/go/conf/v1"

	authenticationV1 "go-wind-admin/api/gen/go/authentication/service/v1"

	"go-wind-admin/pkg/jwt"
)

func testRSAKeys(t *testing.T) (string, string) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	privatePEM := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der})
	publicDER, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	return string(privatePEM), string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: publicDER}))
}

func ptrString(s string) *string { return &s }

func decodeJWTHeader(t *testing.T, headerSeg string) string {
	t.Helper()
	body, err := base64.RawURLEncoding.DecodeString(headerSeg)
	if err != nil {
		t.Fatalf("decode header segment: %v", err)
	}
	return string(body)
}

func TestNewAdminAuthenticator_RS256(t *testing.T) {
	testRSAPrivateKey, testRSAPublicKey := testRSAKeys(t)
	jwtCfg := &conf.Authentication_Jwt{
		Method:     "RS256",
		PrivateKey: ptrString(testRSAPrivateKey),
		PublicKey:  ptrString(testRSAPublicKey),
	}

	auth, err := newAdminAuthenticator(jwtCfg)
	if err != nil {
		t.Fatalf("newAdminAuthenticator(RS256) failed: %v", err)
	}

	exp := time.Now().Add(15 * time.Minute)
	payload := &authenticationV1.UserTokenPayload{Username: ptrString("admin"), UserId: 1}
	token, err := auth.CreateIdentity(*jwt.NewUserTokenAuthClaims(payload, &exp))
	if err != nil {
		t.Fatalf("CreateIdentity failed: %v", err)
	}

	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		t.Fatalf("expected 3-part JWT, got %d", len(parts))
	}
	if header := decodeJWTHeader(t, parts[0]); !strings.Contains(header, `"alg":"RS256"`) {
		t.Fatalf("header does not declare RS256: %s", header)
	}

	if _, err := auth.AuthenticateToken(token); err != nil {
		t.Fatalf("AuthenticateToken failed: %v", err)
	}
	t.Logf("RS256 (private_key+public_key) round-trip OK")
}

// TestNewAdminAuthenticator_RS256PrivateKeyOnly 验证仅配置私钥时，
// 公钥从私钥派生仍可正常签发与校验。
func TestNewAdminAuthenticator_RS256PrivateKeyOnly(t *testing.T) {
	testRSAPrivateKey, _ := testRSAKeys(t)
	jwtCfg := &conf.Authentication_Jwt{
		Method:     "RS256",
		PrivateKey: ptrString(testRSAPrivateKey),
	}

	auth, err := newAdminAuthenticator(jwtCfg)
	if err != nil {
		t.Fatalf("newAdminAuthenticator(private only) failed: %v", err)
	}

	exp := time.Now().Add(15 * time.Minute)
	payload := &authenticationV1.UserTokenPayload{Username: ptrString("admin"), UserId: 1}
	token, err := auth.CreateIdentity(*jwt.NewUserTokenAuthClaims(payload, &exp))
	if err != nil {
		t.Fatalf("CreateIdentity failed: %v", err)
	}
	if _, err := auth.AuthenticateToken(token); err != nil {
		t.Fatalf("AuthenticateToken failed: %v", err)
	}
	t.Log("RS256 (private_key only, public derived) round-trip OK")
}

// TestNewAdminAuthenticator_HS256NoRegression 验证对称算法仍可正常工作。
func TestNewAdminAuthenticator_HS256NoRegression(t *testing.T) {
	jwtCfg := &conf.Authentication_Jwt{
		Method: "HS256",
		Key:    "some_api_key",
	}

	auth, err := newAdminAuthenticator(jwtCfg)
	if err != nil {
		t.Fatalf("newAdminAuthenticator(HS256) failed: %v", err)
	}
	exp := time.Now().Add(15 * time.Minute)
	payload := &authenticationV1.UserTokenPayload{Username: ptrString("admin"), UserId: 1}
	token, err := auth.CreateIdentity(*jwt.NewUserTokenAuthClaims(payload, &exp))
	if err != nil {
		t.Fatalf("CreateIdentity failed: %v", err)
	}
	if header := decodeJWTHeader(t, strings.Split(token, ".")[0]); !strings.Contains(header, `"alg":"HS256"`) {
		t.Fatalf("header does not declare HS256: %s", header)
	}
	if _, err := auth.AuthenticateToken(token); err != nil {
		t.Fatalf("HS256 AuthenticateToken failed: %v", err)
	}
	t.Log("HS256 round-trip OK (no regression)")
}

// TestNewAdminAuthenticator_AsymmetricMissingKey 验证非对称算法缺少密钥时报错。
func TestNewAdminAuthenticator_AsymmetricMissingKey(t *testing.T) {
	jwtCfg := &conf.Authentication_Jwt{Method: "RS256"}
	if _, err := newAdminAuthenticator(jwtCfg); err == nil {
		t.Fatal("expected error for RS256 without keys, got nil")
	}
}

// TestGetExpires_UsesConfig 验证过期时间优先读取配置。
func TestGetExpires_UsesConfig(t *testing.T) {
	a := &Authenticator{
		jwtCfg: &conf.Authentication_Jwt{
			AccessTokenExpires:  durationpb.New(30 * time.Second),
			RefreshTokenExpires: durationpb.New(48 * time.Hour),
		},
	}
	if got := a.GetAccessTokenExpires(authenticationV1.ClientType_admin); got != 30*time.Second {
		t.Fatalf("access expires = %v, want 30s", got)
	}
	if got := a.GetRefreshTokenExpires(authenticationV1.ClientType_admin); got != 48*time.Hour {
		t.Fatalf("refresh expires = %v, want 48h", got)
	}
}

// TestGetExpires_FallbackDefault 验证未配置时回退到默认值。
func TestGetExpires_FallbackDefault(t *testing.T) {
	a := &Authenticator{jwtCfg: &conf.Authentication_Jwt{}}
	if got := a.GetAccessTokenExpires(authenticationV1.ClientType_admin); got != DefaultAccessTokenExpires {
		t.Fatalf("access expires = %v, want default %v", got, DefaultAccessTokenExpires)
	}
	if got := a.GetRefreshTokenExpires(authenticationV1.ClientType_admin); got != DefaultRefreshTokenExpires {
		t.Fatalf("refresh expires = %v, want default %v", got, DefaultRefreshTokenExpires)
	}
}
