import { connect, migrate } from './infra/database/database.ts';

const url = process.env['OMNORY_DATABASE_URL'];
if (!url) throw new Error('OMNORY_DATABASE_URL is required');
const db = connect(url, 1);
try {
  const applied = await migrate(db);
  process.stdout.write(`${applied.length ? `applied: ${applied.join(', ')}` : 'up to date'}\n`);
} finally {
  await db.close();
}
