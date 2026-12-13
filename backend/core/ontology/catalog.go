// Package ontology validates the graph portion of an ontology draft.
package ontology

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

type object struct {
	Fields map[string]string
}

type link struct {
	From, To string
	Fields   map[string]string
}

type step struct {
	Link    string
	Reverse bool
	Where   map[string]json.RawMessage
}

type path struct {
	Start string
	Steps []step
}

type draft struct {
	Format, ID string
	Version    int
	Types      map[string]object
	Links      map[string]link
	Paths      map[string]path
}

// Catalog holds validated path endpoints. It does not publish the draft or execute rules.
type Catalog struct {
	ID      string
	Version int
	ends    map[string]string
}

// Endpoint returns the type reached by a named path.
func (c *Catalog) Endpoint(name string) (string, bool) {
	end, ok := c.ends[name]
	return end, ok
}

func checkFields(owner string, fields map[string]string) error {
	for _, name := range slices.Sorted(maps.Keys(fields)) {
		if name == "" || name == "id" {
			return fmt.Errorf("%s: invalid field %q", owner, name)
		}
		switch strings.TrimSuffix(fields[name], "?") {
		case "string", "integer", "boolean", "date", "instant":
		default:
			return fmt.Errorf("%s.%s: invalid type %q", owner, name, fields[name])
		}
	}
	return nil
}

// LoadGraph checks object, link and path references before exposing the graph.
func LoadGraph(data []byte) (*Catalog, error) {
	var d draft
	if err := json.Unmarshal(data, &d); err != nil {
		return nil, fmt.Errorf("decode graph: %w", err)
	}
	if d.Format != "ontology-agent/0.1" || strings.TrimSpace(d.ID) == "" || d.Version < 1 || len(d.Types) == 0 {
		return nil, fmt.Errorf("invalid graph format, identity, version or missing types")
	}
	for _, name := range slices.Sorted(maps.Keys(d.Types)) {
		if name == "" {
			return nil, fmt.Errorf("blank object type")
		}
		if err := checkFields(name, d.Types[name].Fields); err != nil {
			return nil, err
		}
	}
	for _, name := range slices.Sorted(maps.Keys(d.Links)) {
		l := d.Links[name]
		_, from := d.Types[l.From]
		_, to := d.Types[l.To]
		if name == "" || !from || !to {
			return nil, fmt.Errorf("invalid link %q (%s -> %s)", name, l.From, l.To)
		}
		if err := checkFields(name, l.Fields); err != nil {
			return nil, err
		}
	}
	c := &Catalog{ID: d.ID, Version: d.Version, ends: make(map[string]string)}
	for _, name := range slices.Sorted(maps.Keys(d.Paths)) {
		p := d.Paths[name]
		current := p.Start
		if _, ok := d.Types[current]; !ok || name == "" || len(p.Steps) == 0 {
			return nil, fmt.Errorf("invalid path %q starting at %q", name, current)
		}
		for i, s := range p.Steps {
			l, ok := d.Links[s.Link]
			from, to := l.From, l.To
			if s.Reverse {
				from, to = to, from
			}
			if !ok || from != current {
				return nil, fmt.Errorf("path %s step %d: cannot follow %q from %s", name, i+1, s.Link, current)
			}
			for _, field := range slices.Sorted(maps.Keys(s.Where)) {
				if _, ok := l.Fields[field]; !ok {
					return nil, fmt.Errorf("path %s step %d: unknown field %s.%s", name, i+1, s.Link, field)
				}
			}
			current = to
		}
		c.ends[name] = current
	}
	return c, nil
}
