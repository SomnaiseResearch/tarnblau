// Each integration suite assigns its own temporary workspace before importing the store.
// Never inherit the developer's or deployment's database location into the test runner.
delete process.env.PRIVACY_DATA;
