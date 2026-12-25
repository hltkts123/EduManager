import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pythonCommand = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

console.log('--- E2E Database Prep ---');
const backendDir = path.resolve(__dirname, '../../backend');
const runId = (process.env.E2E_RUN_ID || `${Date.now()}-${process.pid}`).replace(/[^a-zA-Z0-9_-]/g, '_');
const dbFileName = `edumanager_e2e_${runId}.db`;
const dbUrl = `sqlite:///./${dbFileName}`;
const dbFile = path.resolve(backendDir, dbFileName);

if (fs.existsSync(dbFile)) {
  fs.unlinkSync(dbFile);
  console.log(`Deleted ${dbFile}`);
}

['-wal', '-shm'].forEach((ext) => {
  const fPath = dbFile + ext;
  if (fs.existsSync(fPath)) fs.unlinkSync(fPath);
});

console.log('Running Alembic migrations...');
execSync(`${pythonCommand} -m alembic upgrade head`, {
  cwd: backendDir,
  env: { ...process.env, DATABASE_URL: dbUrl },
  stdio: 'inherit'
});

console.log('Seeding demo data...');
execSync(`${pythonCommand} -m seed.demo_data`, {
  cwd: backendDir,
  env: { ...process.env, DATABASE_URL: dbUrl },
  stdio: 'inherit'
});
console.log(`Prep complete: ${dbFileName}`);
