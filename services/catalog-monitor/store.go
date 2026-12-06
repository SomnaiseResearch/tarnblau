package main

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Advisory lock key of a monitor run, so that only one replica checks at a time.
const runLock = 7_366_113

type store struct {
	pool *pgxpool.Pool
}

// lock takes the run lock on a dedicated connection. ok is false when another run holds it.
func (s *store) lock(ctx context.Context) (release func(), ok bool, err error) {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, false, err
	}
	if err := conn.QueryRow(ctx, "select pg_try_advisory_lock($1)", runLock).Scan(&ok); err != nil || !ok {
		conn.Release()
		return nil, false, err
	}
	return func() {
		_, _ = conn.Exec(context.Background(), "select pg_advisory_unlock($1)", runLock)
		conn.Release()
	}, true, nil
}

// record stores a check result and returns how many runs in a row the target has failed.
func (s *store) record(ctx context.Context, brokerID, kind, target string, check result) (int, error) {
	var failures int
	err := s.pool.QueryRow(ctx, `
		insert into catalog_checks (broker_id, kind, target, status, detail, consecutive_failures, checked_at)
		values ($1, $2, $3, $4, $5, case when $4 = 'failed' then 1 else 0 end, now())
		on conflict (broker_id, kind, target) do update set
			status = excluded.status,
			detail = excluded.detail,
			checked_at = excluded.checked_at,
			consecutive_failures = case
				when excluded.status = 'failed' then catalog_checks.consecutive_failures + 1
				when excluded.status = 'ok' then 0
				else catalog_checks.consecutive_failures
			end
		returning consecutive_failures`,
		brokerID, kind, target, check.status, check.detail).Scan(&failures)
	return failures, err
}

// pause adds a pause override unless one exists already (an operator's decision always wins).
func (s *store) pause(ctx context.Context, brokerID, reason string) (bool, error) {
	tag, err := s.pool.Exec(ctx, `
		insert into broker_overrides (broker_id, paused, reason) values ($1, true, $2)
		on conflict (broker_id) do nothing`, brokerID, reason)
	return tag.RowsAffected() == 1, err
}

// unpause removes a pause only if this monitor created it.
func (s *store) unpause(ctx context.Context, brokerID string) (bool, error) {
	tag, err := s.pool.Exec(ctx, `
		delete from broker_overrides
		where broker_id = $1 and updated_by is null and starts_with(reason, $2)`, brokerID, pauseReasonPrefix)
	return tag.RowsAffected() == 1, err
}

// prune drops results for targets that are no longer in the catalog.
func (s *store) prune(ctx context.Context, kinds []string, before time.Time) (int64, error) {
	tag, err := s.pool.Exec(ctx, `delete from catalog_checks where kind = any($1) and checked_at < $2`, kinds, before)
	return tag.RowsAffected(), err
}
