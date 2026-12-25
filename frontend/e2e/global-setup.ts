import { execSync } from 'child_process';
import path from 'path';

async function globalSetup() {
  const pythonCommand = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const backendDir = path.resolve(process.cwd(), '../backend');
  const backendPort = Number(process.env.E2E_BACKEND_PORT || 8000);
  const dbUrl = process.env.DATABASE_URL || '';

  if (!dbUrl || (dbUrl.includes('edumanager.db') && !dbUrl.includes('edumanager_e2e'))) {
    throw new Error(`Unsafe E2E DATABASE_URL in globalSetup: ${dbUrl}`);
  }

  // Verify the backend webServer started and migrated the isolated DB cleanly.
  const response = await fetch(`http://127.0.0.1:${backendPort}/health/ready`);
  if (!response.ok) {
    throw new Error(`E2E backend readiness probe failed with HTTP ${response.status}`);
  }

  const alembicEnv = { ...process.env, DATABASE_URL: dbUrl };
  const current = execSync(`${pythonCommand} -m alembic current`, {
    cwd: backendDir,
    env: alembicEnv,
    encoding: 'utf8',
  }).trim();
  const heads = execSync(`${pythonCommand} -m alembic heads`, {
    cwd: backendDir,
    env: alembicEnv,
    encoding: 'utf8',
  })
    .trim()
    .split(/\s+/)[0];

  if (!heads || !current.includes(heads)) {
    throw new Error(`Alembic migration verification failed on E2E DB. current="${current}", expected head="${heads}"`);
  }
}

export default globalSetup;
