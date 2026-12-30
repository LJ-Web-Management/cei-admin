// Prints "busy" while a course is being made. ops/update.sh asks before it restarts the panel, because a restart would begin the course again.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
const file = join(process.env.DATA_DIR || 'data', 'admin.db');
if (existsSync(file)) {
  const db = new DatabaseSync(file, { readOnly: true }); db.exec('PRAGMA busy_timeout=5000');
  const made = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='jobs'").get();
  if (made && db.prepare("SELECT 1 FROM jobs WHERE json_extract(data,'$.status')='running' LIMIT 1").get()) console.log('busy');
  db.close();
}
