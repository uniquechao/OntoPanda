package plm

import "testing"

func TestProductionChange(t *testing.T) {
	c, err := ProductionChange()
	if err != nil {
		t.Fatal(err)
	}
	if c.ID != "plm" || c.Version != 1 {
		t.Fatalf("unexpected model %s@%d", c.ID, c.Version)
	}
	for path, want := range map[string]string{
		"old": "PartRevision", "target": "PartRevision", "impact": "Product",
		"qualifiedSuppliers": "Supplier", "gate": "ReviewGate",
	} {
		if got, ok := c.Endpoint(path); !ok || got != want {
			t.Errorf("%s ends at %q, want %q", path, got, want)
		}
	}
	if _, ok := c.Endpoint("unknown"); ok {
		t.Fatal("unknown path resolved")
	}
}
