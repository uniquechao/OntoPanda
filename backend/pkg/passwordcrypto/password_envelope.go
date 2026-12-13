// Package passwordcrypto 承载登录/改密/建用户口令传输的加解密。
//
// P1-12 B 路线（混合信封）：前端以随机 AES-256-GCM 会话密钥加密口令，
// 再用 RSA-2048 OAEP(SHA-256) 包裹会话密钥，信封格式：
//
//	"rsa-v1:<base64(wrappedKey)>:<base64(nonce)>:<base64(cipher)>"
//
// 登录私钥只从部署环境注入。旧版 AES-CBC 兼容逻辑由 DecryptTransferPassword 处理。
package passwordcrypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"os"
	"strings"
	"sync"

	gocrypto "github.com/tx7do/go-utils/crypto"
)

const (
	// EnvelopePrefix 信封格式版本前缀（库侧格式契约的本地别名）。
	EnvelopePrefix = gocrypto.EnvelopePrefix
	// EnvPrivateKey 指定部署私钥的环境变量名。
	EnvPrivateKey = "GOWIND_PASSWORD_RSA_PRIVATE_KEY"
)

// 只保留上游公开的开发公钥，用于拒绝对应的私钥。
const devPublicPEM = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAokP/jWVwJFzdxUlb6vno
NO7MStZysy4067GhGei25fJiyBkJCZlwH6LlctBbyGlqwvcg5kg+LfsQx9du4edc
MqtvSBieqJjpjrIBNqg3DGdtWdDt4SPtQ1lkni5dxwB1TH4waLb8TnVjpJ2v5cBk
ymUdiCf3GRq7U5PIWrYO/b7x+H0n+a7JyKQ/EzvKbZC417YgPfxEycCzWIE5kj4E
RWMN3FXyIcaMEt1wPOF+BoC3nanw7MDW0Kz4iVXIY5FL8yIqc9QtBnfQ1gxwdeUJ
I7AHkeXzhHsSUn1jiMDB5en42rBqDKfg+8fIxKcox8s/sKyoYOOZs88+wyJyy0kI
CwIDAQAB
-----END PUBLIC KEY-----`

var (
	mu       sync.RWMutex
	privateK *rsa.PrivateKey
)

func init() {
	loadPrivateKey(os.Getenv(EnvPrivateKey))
}

func loadPrivateKey(pemStr string) {
	pemStr = strings.ReplaceAll(strings.TrimSpace(pemStr), "\\n", "\n")
	key, err := gocrypto.ParsePrivateKeyPEM(pemStr)
	if err != nil {
		key = nil
	}
	mu.Lock()
	privateK = key
	mu.Unlock()
}

// ReloadFromEnv 重新装载私钥（env 热变更/测试用）。
func ReloadFromEnv() { loadPrivateKey(os.Getenv(EnvPrivateKey)) }

// HasDeploymentKey requires a parsed key distinct from the public development fixture.
func HasDeploymentKey() bool {
	key := privateKey()
	if key == nil {
		return false
	}
	block, _ := pem.Decode([]byte(devPublicPEM))
	if block == nil {
		return false
	}
	dev, err := x509.ParsePKIXPublicKey(block.Bytes)
	return err == nil && !key.PublicKey.Equal(dev)
}

func privateKey() *rsa.PrivateKey {
	mu.RLock()
	defer mu.RUnlock()
	return privateK
}

// EncryptPasswordEnvelope 混合信封加密（服务端参考实现/单测/运维工具用；
// 前端在 WebCrypto 里独立实现同格式：RSA-OAEP(SHA-256) 包裹 AES-256-GCM 密钥）。
// 编解码本体在 go-utils/crypto，此处只做私钥注入。
func EncryptPasswordEnvelope(plain string) (string, error) {
	key := privateKey()
	if key == nil {
		return "", errors.New("passwordcrypto: private key not loaded")
	}
	return gocrypto.NewEnvelopeCodecFromKey(key).Encrypt(plain)
}

// DecryptTransferPassword 统一口令传输解密入口：
//   - "rsa-v1:" 前缀 → 混合信封解密（go-utils/crypto EnvelopeCodec）；
//   - 其余 → 旧 base64+AES-128-CBC(DefaultAESKey, key=IV) 过渡兼容。
//
// 返回明文口令；格式/解密失败返回错误（调用方以 400 语义透传）。
func DecryptTransferPassword(v string) (string, error) {
	if strings.HasPrefix(v, EnvelopePrefix) {
		key := privateKey()
		if key == nil {
			return "", errors.New("passwordcrypto: private key not loaded")
		}
		return gocrypto.NewEnvelopeCodecFromKey(key).Decrypt(v)
	}
	return decryptLegacy(v)
}

// decryptLegacy 旧前端形态：base64(AES-128-CBC, key=IV=DefaultAESKey)。
func decryptLegacy(v string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(v)
	if err != nil {
		return "", errors.New("passwordcrypto: invalid legacy base64")
	}
	block, err := aes.NewCipher(gocrypto.DefaultAESKey)
	if err != nil {
		return "", err
	}
	if len(raw) == 0 || len(raw)%block.BlockSize() != 0 {
		return "", errors.New("passwordcrypto: legacy length mismatch")
	}
	plain := make([]byte, len(raw))
	cipher.NewCBCDecrypter(block, gocrypto.DefaultAESKey).CryptBlocks(plain, raw)
	return string(unpadPKCS7(plain, block.BlockSize())), nil
}

// unpadPKCS7 剥除 PKCS7 填充（非法填充按 0 长处理，交上层以 400 报格式错）。
func unpadPKCS7(data []byte, blockSize int) []byte {
	if len(data) == 0 || len(data)%blockSize != 0 {
		return data
	}
	pad := int(data[len(data)-1])
	if pad <= 0 || pad > blockSize || pad > len(data) {
		return data
	}
	for _, b := range data[len(data)-pad:] {
		if int(b) != pad {
			return data
		}
	}
	return data[:len(data)-pad]
}
