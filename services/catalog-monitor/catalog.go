package main

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
)

// broker is the part of a catalog entry the monitor needs (packages/catalog/generated/catalog.json).
type broker struct {
	ID         string `json:"id"`
	Website    string `json:"website"`
	Status     string `json:"status"`
	Automation string `json:"automation"`
	Removal    struct {
		Email   *string `json:"email"`
		FormURL *string `json:"formUrl"`
	} `json:"removal"`
	Sources []struct {
		URL string `json:"url"`
	} `json:"sources"`
}

func loadCatalog(path string) ([]broker, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var bundle struct {
		Version int      `json:"version"`
		Brokers []broker `json:"brokers"`
	}
	if err := json.Unmarshal(data, &bundle); err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	if bundle.Version != 1 || len(bundle.Brokers) == 0 {
		return nil, fmt.Errorf("%s: unsupported catalog bundle", path)
	}
	return bundle.Brokers, nil
}

// urls lists the distinct https URLs of a broker: website, opt-out form and sources.
func (b broker) urls() []string {
	seen := map[string]bool{}
	var list []string
	add := func(raw string) {
		parsed, err := url.Parse(raw)
		if err != nil || parsed.Scheme != "https" || parsed.Host == "" || seen[raw] {
			return
		}
		seen[raw] = true
		list = append(list, raw)
	}
	add(b.Website)
	if b.Removal.FormURL != nil {
		add(*b.Removal.FormURL)
	}
	for _, source := range b.Sources {
		add(source.URL)
	}
	return list
}

func origin(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	return parsed.Scheme + "://" + parsed.Host
}
