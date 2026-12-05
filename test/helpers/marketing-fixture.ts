import assert from 'node:assert/strict';
import { z } from 'zod';
import { db, seal, unseal } from '../../services/store.ts';
import { sqlText } from './sql.ts';

export type MarketingFixture = 'signup-code' | 'store-offline-profile' | 'read-profile-blob';

switch (process.argv[2]) {
  case 'signup-code': {
    const row = db.prepare('SELECT mail FROM account_verification_intents').get();
    const verification = z.object({ code: z.string() }).parse(unseal<unknown>(sqlText(row, 'mail')));
    process.stdout.write(verification.code);
    break;
  }
  case 'store-offline-profile': {
    const profile = seal({ name: 'Synthetische Altakte', email: 'legacy-fixture@example.invalid', sample: true });
    db.prepare("UPDATE spaces SET demo=0,profile=?,mode='test'").run(profile);
    process.stdout.write(profile);
    break;
  }
  case 'read-profile-blob':
    process.stdout.write(sqlText(db.prepare('SELECT profile FROM spaces').get(), 'profile'));
    break;
  default:
    assert.fail('Unknown marketing fixture action.');
}
db.close();
