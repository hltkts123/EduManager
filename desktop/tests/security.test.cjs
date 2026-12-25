const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isAllowedAppUrl,
  validateUpdateFeedUrl,
  buildRendererCsp,
  isNewerVersion,
} = require('../src/security.cjs');

test('isAllowedAppUrl only permits the active loopback backend origin and explicit dev origin', () => {
  const opts = {
    backendOrigin: 'http://127.0.0.1:45123',
    devServerUrl: 'http://localhost:5173',
    isPackaged: true,
  };

  assert.equal(isAllowedAppUrl('http://127.0.0.1:45123/#/students', opts), true);
  assert.equal(isAllowedAppUrl('http://127.0.0.1:17800/#/students', opts), false);
  assert.equal(isAllowedAppUrl('http://localhost:5173/#/login', opts), false);
  assert.equal(isAllowedAppUrl('https://login.microsoftonline.com/common', opts), false);
  assert.equal(isAllowedAppUrl('file:///C:/app/index.html', opts), false);

  assert.equal(
    isAllowedAppUrl('http://localhost:5173/#/login', { ...opts, isPackaged: false }),
    true,
  );
});

test('validateUpdateFeedUrl rejects HTTP, embedded credentials, and placeholder/localhost domains', () => {
  assert.equal(validateUpdateFeedUrl('https://updates.edumanager.vn/releases/'), 'https://updates.edumanager.vn/releases/');
  assert.equal(validateUpdateFeedUrl('http://updates.edumanager.vn/releases/'), '');
  assert.equal(validateUpdateFeedUrl('https://user:pass@updates.edumanager.vn/releases/'), '');
  assert.equal(validateUpdateFeedUrl('https://updates.example.com/edumanager/'), '');
  assert.equal(validateUpdateFeedUrl('https://example.org/releases/'), '');
  assert.equal(validateUpdateFeedUrl('https://localhost/releases/'), '');
  assert.equal(validateUpdateFeedUrl('https://127.0.0.1:8443/releases/'), '');
  assert.equal(validateUpdateFeedUrl(''), '');
});

test('buildRendererCsp disables unsafe-inline scripts for packaged loopback UI and enforces framing restrictions', () => {
  const packagedCsp = buildRendererCsp({ isDevServer: false });
  assert.match(packagedCsp, /script-src 'self';/);
  assert.doesNotMatch(packagedCsp, /script-src[^;]*'unsafe-inline'/);
  assert.match(packagedCsp, /frame-ancestors 'none'/);
  assert.match(packagedCsp, /object-src 'none'/);
  assert.match(packagedCsp, /base-uri 'self'/);

  const devCsp = buildRendererCsp({ isDevServer: true, devOrigin: 'http://localhost:5173' });
  assert.match(devCsp, /http:\/\/localhost:5173/);
  assert.match(devCsp, /ws:\/\/localhost:5173/);
});

test('isNewerVersion compares semantic and prerelease versions accurately', () => {
  assert.equal(isNewerVersion('2.0.1', '2.0.0'), true);
  assert.equal(isNewerVersion('2.0.0', '2.0.0'), false);
  assert.equal(isNewerVersion('1.9.9', '2.0.0'), false);
  assert.equal(isNewerVersion('2.1.0', '2.1.0-beta.1'), true);
  assert.equal(isNewerVersion('2.1.0-beta.2', '2.1.0-beta.1'), true);
});
