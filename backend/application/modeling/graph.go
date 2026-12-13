// Package modeling manages the platform catalog, its editable drafts and immutable releases.
package modeling

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	pb "go-wind-admin/api/gen/go/modeling/service/v1"
	"go-wind-admin/core/ontology"
	"go-wind-admin/domains/plm"
)

var identifier = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{0,62}$`)

func validKey(value string) bool {
	return identifier.MatchString(value) && value != "constructor" && value != "prototype"
}

func validLabel(value string, max int) bool {
	return strings.TrimSpace(value) != "" && !strings.ContainsRune(value, 0) && utf8.RuneCountInString(value) <= max
}

type node = map[string]any

// compose projects only editable fields onto the bundled domain definition. A client
// cannot replace rules, mappings, actions, edge metadata or other executable definitions.
func compose(input *pb.SaveDraftRequest, version int32) ([]byte, error) {
	if input == nil || !validKey(input.Id) || !validLabel(input.Title, 80) || input.Revision < 0 {
		return nil, fmt.Errorf("检查模型标识和名称")
	}
	if len(input.Types) < 1 || len(input.Types) > 128 || len(input.Links) > 512 {
		return nil, fmt.Errorf("模型需要 1 至 128 个对象类型，关系不得超过 512 条")
	}
	doc := node{"format": "ontology-agent/0.1", "timeZone": "Asia/Shanghai"}
	baseTypes, baseLinks := node{}, node{}
	if input.Id == "plm" {
		if err := json.Unmarshal(plm.Draft(), &doc); err != nil {
			return nil, err
		}
		baseTypes = doc["types"].(node)
		baseLinks = doc["links"].(node)
	}
	types, links := node{}, node{}
	for _, t := range input.Types {
		if t == nil || !validKey(t.Key) || !validLabel(t.Name, 80) || types[t.Key] != nil || len(t.Fields) > 128 {
			return nil, fmt.Errorf("对象名称、标识或属性数量无效，标识必须唯一")
		}
		fields := map[string]string{}
		for _, f := range t.Fields {
			if f == nil || !validKey(f.Key) || f.Key == "id" || fields[f.Key] != "" {
				return nil, fmt.Errorf("%s 的属性标识无效、重复或使用了内置 id", t.Key)
			}
			switch f.Kind {
			case "string", "date", "instant", "boolean", "integer":
			default:
				return nil, fmt.Errorf("%s.%s 的属性类型无效", t.Key, f.Key)
			}
			fields[f.Key] = f.Kind
			if f.Optional {
				fields[f.Key] += "?"
			}
		}
		obj := node{}
		if base, ok := baseTypes[t.Key].(node); ok {
			obj = base
			for key, kind := range base["fields"].(node) {
				if fields[key] != kind {
					return nil, fmt.Errorf("内置属性 %s.%s 被领域规则引用，必须保留", t.Key, key)
				}
			}
		}
		obj["fields"], obj["name"] = fields, strings.TrimSpace(t.Name)
		types[t.Key] = obj
	}
	for _, l := range input.Links {
		if l == nil || !validKey(l.Key) || !validLabel(l.Name, 80) || links[l.Key] != nil {
			return nil, fmt.Errorf("关系名称或标识无效，标识必须唯一")
		}
		if types[l.Source] == nil || types[l.Target] == nil {
			return nil, fmt.Errorf("关系 %s 引用了不存在的对象", l.Key)
		}
		edge := node{}
		if base, ok := baseLinks[l.Key].(node); ok {
			if base["from"] != l.Source || base["to"] != l.Target {
				return nil, fmt.Errorf("内置关系 %s 的方向不可更改", l.Key)
			}
			edge = base
		}
		edge["from"], edge["to"], edge["name"] = l.Source, l.Target, strings.TrimSpace(l.Name)
		links[l.Key] = edge
	}
	for key := range baseTypes {
		if types[key] == nil {
			return nil, fmt.Errorf("缺少内置对象 %s", key)
		}
	}
	for key := range baseLinks {
		if links[key] == nil {
			return nil, fmt.Errorf("缺少内置关系 %s", key)
		}
	}
	doc["types"], doc["links"] = types, links
	doc["title"], doc["id"] = strings.TrimSpace(input.Title), input.Id
	doc["status"], doc["version"] = "draft", version
	body, err := json.Marshal(doc)
	if err != nil {
		return nil, err
	}
	if len(body) > 512*1024 {
		return nil, fmt.Errorf("模型文档超过 512 KiB")
	}
	_, err = ontology.LoadGraph(body)
	return body, err
}

func release(body []byte, id string, number int32) ([]byte, error) {
	graph, err := ontology.LoadGraph(body)
	if err != nil || graph.ID != id || graph.Version != int(number) {
		return nil, fmt.Errorf("模型版本或定义不一致，请重新保存草稿")
	}
	var doc node
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, err
	}
	doc["status"] = "published"
	return json.Marshal(doc)
}
