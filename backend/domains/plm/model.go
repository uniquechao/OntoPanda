// Package plm owns the product lifecycle model and its business definitions.
package plm

import (
	_ "embed"

	"go-wind-admin/core/ontology"
)

//go:embed production-change.model.json
var productionChange []byte

// ProductionChange loads the engineering change draft without publishing it.
func ProductionChange() (*ontology.Catalog, error) {
	return ontology.LoadGraph(productionChange)
}

// Draft returns an independent copy of the bundled PLM definitions.
func Draft() []byte { return append([]byte(nil), productionChange...) }
