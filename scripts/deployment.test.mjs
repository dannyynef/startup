import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('a failed frontend build stops deployment before removing files or calling SSH', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'connect4-deploy-test-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  for (const directory of ['bin', 'service', 'build']) mkdirSync(join(fixture, directory));
  const script = join(fixture, 'deployService.sh');
  copyFileSync(new URL('../deployService.sh', import.meta.url), script);
  writeFileSync(join(fixture, 'service/dbConfig.json'), '{}');
  writeFileSync(join(fixture, 'key.pem'), 'test key only');
  writeFileSync(join(fixture, 'build/existing'), 'preserve this package');
  // Installation succeeds, build fails, and any attempted remote call is recorded.
  writeFileSync(join(fixture, 'bin/npm'), '#!/bin/sh\nif [ "$1" = "ci" ]; then exit 0; fi\nexit 29\n', { mode: 0o700 });
  for (const name of ['ssh', 'scp']) {
    writeFileSync(join(fixture, 'bin', name), '#!/bin/sh\ntouch "$DEPLOY_TEST_MARKER"\nexit 1\n', { mode: 0o700 });
  }
  const marker = join(fixture, 'remote-command-attempted');
  const result = spawnSync('bash', [script, '-k', join(fixture, 'key.pem'), '-h', 'example.invalid', '-s', 'startup'], {
    cwd: fixture,
    env: { ...process.env, PATH: `${join(fixture, 'bin')}:${process.env.PATH}`, DEPLOY_TEST_MARKER: marker },
    encoding: 'utf8',
  });
  assert.equal(result.status, 29);
  assert.equal(existsSync(marker), false);
  assert.equal(readFileSync(join(fixture, 'build/existing'), 'utf8'), 'preserve this package');
});
