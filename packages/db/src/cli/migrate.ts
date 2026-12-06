import { connect } from '../client.ts';
import { runMigrations } from '../migrate.ts';

const database = connect(process.env.DATABASE_URL, { max: 1, application: 'forget-me-migrate' });
try {
  await runMigrations(database);
  console.log('migrations applied');
} finally {
  await database.close();
}
