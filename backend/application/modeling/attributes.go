package modeling

import (
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"time"
)

type definition struct {
	Fields       map[string]string
	From, To     string
	AllowedRoles []string
}

type publishedModel struct {
	Types, Links map[string]definition
}

var recordKey = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$`)

func correctType(value any, kind string) bool {
	switch v := value.(type) {
	case string:
		switch kind {
		case "string":
			return validLabel(v, 2000)
		case "date":
			_, err := time.Parse(time.DateOnly, v)
			return err == nil
		case "instant":
			_, err := time.Parse(time.RFC3339, v)
			return err == nil
		}
	case bool:
		return kind == "boolean"
	case json.Number:
		n, err := v.Int64()
		return kind == "integer" && err == nil && n >= -9007199254740991 && n <= 9007199254740991
	}
	return false
}

// Attribute values are scalars. Token decoding rejects duplicate keys and
// prevents rounding of large JSON numbers before validation.
func (def definition) validate(raw string) error {
	if len(raw) > 8192 {
		return invalid("属性总大小超过 8 KiB")
	}
	dec := json.NewDecoder(strings.NewReader(raw))
	dec.UseNumber()
	if token, err := dec.Token(); err != nil || token != json.Delim('{') {
		return invalid("属性必须是 JSON 对象")
	}
	seen := map[string]bool{}
	for dec.More() {
		token, err := dec.Token()
		key, ok := token.(string)
		if err != nil || !ok || seen[key] || def.Fields[key] == "" {
			return invalid("属性未定义、重复或格式无效")
		}
		seen[key] = true
		kind := strings.TrimSuffix(def.Fields[key], "?")
		value, err := dec.Token()
		if err != nil || !correctType(value, kind) {
			return invalid(fmt.Sprintf("属性 %s 需要 %s 类型的有效值", key, kind))
		}
		if key == "role" && len(def.AllowedRoles) > 0 && !slices.Contains(def.AllowedRoles, fmt.Sprint(value)) {
			return invalid("关系角色不在允许范围内")
		}
	}
	if token, err := dec.Token(); err != nil || token != json.Delim('}') {
		return invalid("属性格式不完整")
	}
	if _, err := dec.Token(); err != io.EOF {
		return invalid("属性后存在多余数据")
	}
	for key, kind := range def.Fields {
		if !seen[key] && !strings.HasSuffix(kind, "?") {
			return invalid("缺少必填属性 " + key)
		}
	}
	return nil
}
