package main

import (
	"bufio"
	"strings"
)

// robotsRules holds the Allow and Disallow rules that apply to one crawler, parsed according to RFC 9309.
type robotsRules struct {
	rules []robotsRule
	// denyAll is set when robots.txt could not be read in a way that permits crawling (401, 403, 429, 5xx, errors).
	denyAll bool
}

type robotsRule struct {
	allow   bool
	pattern string
}

// parseRobots selects the groups for the given product token (case-insensitive), or the "*" groups when no group
// names it, and combines their rules.
func parseRobots(body, token string) robotsRules {
	type group struct {
		agents []string
		rules  []robotsRule
	}
	var groups []*group
	var current *group
	lastWasAgent := false
	scanner := bufio.NewScanner(strings.NewReader(body))
	scanner.Buffer(make([]byte, 64*1024), 512*1024)
	for scanner.Scan() {
		line := scanner.Text()
		if i := strings.IndexByte(line, '#'); i >= 0 {
			line = line[:i]
		}
		key, value, found := strings.Cut(line, ":")
		if !found {
			continue
		}
		key = strings.ToLower(strings.TrimSpace(key))
		value = strings.TrimSpace(value)
		switch key {
		case "user-agent":
			if current == nil || !lastWasAgent {
				current = &group{}
				groups = append(groups, current)
			}
			current.agents = append(current.agents, strings.ToLower(value))
			lastWasAgent = true
		case "allow", "disallow":
			lastWasAgent = false
			if current == nil || value == "" {
				continue
			}
			current.rules = append(current.rules, robotsRule{allow: key == "allow", pattern: value})
		default:
			lastWasAgent = false
		}
	}
	token = strings.ToLower(token)
	var named, wildcard []robotsRule
	for _, g := range groups {
		for _, agent := range g.agents {
			if agent == token {
				named = append(named, g.rules...)
				break
			}
			if agent == "*" {
				wildcard = append(wildcard, g.rules...)
				break
			}
		}
	}
	if named != nil {
		return robotsRules{rules: named}
	}
	return robotsRules{rules: wildcard}
}

// allowed applies the longest matching rule; on a tie Allow wins. /robots.txt itself is always allowed.
func (r robotsRules) allowed(path string) bool {
	if path == "/robots.txt" {
		return true
	}
	if r.denyAll {
		return false
	}
	best, allow := -1, true
	for _, rule := range r.rules {
		if !matchRobotsPattern(rule.pattern, path) {
			continue
		}
		if n := len(rule.pattern); n > best || (n == best && rule.allow) {
			best, allow = n, rule.allow
		}
	}
	return allow
}

// matchRobotsPattern matches a path against a robots.txt pattern with "*" wildcards and an optional trailing "$".
func matchRobotsPattern(pattern, path string) bool {
	anchored := strings.HasSuffix(pattern, "$")
	pattern = strings.TrimSuffix(pattern, "$")
	parts := strings.Split(pattern, "*")
	if !strings.HasPrefix(path, parts[0]) {
		return false
	}
	position := len(parts[0])
	for i := 1; i < len(parts); i++ {
		part := parts[i]
		if i == len(parts)-1 && anchored {
			return strings.HasSuffix(path[position:], part)
		}
		index := strings.Index(path[position:], part)
		if index < 0 {
			return false
		}
		position += index + len(part)
	}
	return !anchored || position == len(path)
}
