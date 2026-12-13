package ontology

import (
	"strings"
	"testing"
)

func TestInvalidGraph(t *testing.T) {
	const valid = `{"format":"ontology-agent/0.1","id":"example","version":1,
		"types":{"A":{},"B":{}},"links":{"ab":{"from":"A","to":"B","fields":{"role":"string?"}}},
		"paths":{"p":{"start":"A","steps":[{"link":"ab","where":{"role":"x"}}]}}}`
	if _, err := LoadGraph([]byte(valid)); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ old, replacement string }{
		{`"version":1`, `"version":0`},
		{`"to":"B"`, `"to":"C"`},
		{`"string?"`, `"float"`},
		{`"start":"A"`, `"start":"B"`},
		{`"link":"ab"`, `"link":"missing"`},
		{`"role":"x"`, `"unknown":"x"`},
		{`"steps":[`, `"steps":[{"link":"ab"},`},
		{`"id"`, `!`},
	} {
		if _, err := LoadGraph([]byte(strings.Replace(valid, tc.old, tc.replacement, 1))); err == nil {
			t.Errorf("accepted invalid graph after replacing %s with %s", tc.old, tc.replacement)
		}
	}
}
