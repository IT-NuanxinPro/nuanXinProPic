import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { updateBingStats } from '../../lib/bing-only-stats.mjs'

const repository = fileURLToPath(new URL('../../../', import.meta.url))
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bing-only-fixture-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const bin = path.join(root, 'bin')
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, 'aws'), '#!/usr/bin/env node\nrequire("fs").appendFileSync(process.env.AWS_LOG, JSON.stringify(process.argv.slice(2)) + "\\n")\n', { mode: 0o755 })
  for (const dir of ['wallpaper/desktop', 'thumbnail/desktop', 'preview/desktop', 'bing/meta', 'data/desktop', 'data/bing']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true })
    fs.writeFileSync(path.join(root, dir, 'latest.json'), '{}')
  }
  const log = path.join(root, 'aws.jsonl')
  const env = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, AWS_LOG: log, CLOUDFLARE_ACCOUNT_ID: 'fixture', CLOUDFLARE_R2_ACCESS_KEY: 'mock', CLOUDFLARE_R2_SECRET_KEY: 'mock', GITHUB_OUTPUT: path.join(root, 'outputs'), BING_ONLY: 'true' }
  return { root, env, calls: () => fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) }
}

test('Bing release preserves every static total and records zero static additions', () => {
  const original = { total: { desktop: 102, mobile: 80, avatar: 20, video: 9, bing: 12 }, series: { desktop: { custom: true } }, releases: [{ tag: 'v0.0.0-schedule-one', added: { desktop: 2 } }], custom: 'keep' }
  const before = structuredClone(original)
  const result = updateBingStats(original, { total: 13 }, { tag: 'v1.5.21', date: '2026-12-11', previous: 12, now: 123 })
  assert.deepEqual(result.total, { ...before.total, bing: 13 })
  assert.deepEqual(result.releases[0].added, { desktop: 0, mobile: 0, avatar: 0, bing: 1 })
  assert.deepEqual(result.releases.slice(1), before.releases)
  assert.deepEqual(result.series, before.series)
  assert.equal(result.custom, 'keep')
  assert.deepEqual(original, before)
})

test('Bing media upload never scans or uploads static image directories', t => {
  const f = fixture(t)
  execFileSync('bash', [path.join(repository, 'scripts/upload-r2.sh'), '--bing-only'], { cwd: f.root, env: f.env, stdio: 'pipe' })
  assert.deepEqual(f.calls().map(args => args[2]), ['bing/meta/'])
})

test('Bing JSON branch only uploads authoritative Bing JSON, including same-size latest', t => {
  const f = fixture(t)
  const workflow = fs.readFileSync(path.join(repository, '.github/workflows/sync-all.yml'), 'utf8')
  const step = workflow.split('      - name: Upload JSON data to R2\n')[1].split('\n      - name:')[0]
  const script = step.split('        run: |\n')[1].split('\n').map(line => line.slice(10)).join('\n')
  execFileSync('bash', ['-e', '-c', script], { cwd: f.root, env: f.env, stdio: 'pipe' })
  const calls = f.calls()
  assert.ok(calls.every(args => args[2].startsWith('bing/meta/') && args[3].startsWith('s3://wallpaper-images/data/bing/')))
  assert.ok(calls.some(args => args[1] === 'cp' && args[2] === 'bing/meta/latest.json'))
})

test('explicit full sync retains the original static and Bing media directories', t => {
  const f = fixture(t)
  execFileSync('bash', [path.join(repository, 'scripts/upload-r2.sh'), '--full'], { cwd: f.root, env: f.env, stdio: 'pipe' })
  assert.deepEqual(f.calls().map(args => args[2]), ['wallpaper/', 'thumbnail/', 'preview/', 'bing/meta/'])
})

test('workflow shell steps remain syntactically valid for manual full sync', () => {
  const workflow = fs.readFileSync(path.join(repository, '.github/workflows/sync-all.yml'), 'utf8')
  for (const block of workflow.split('        run: |\n').slice(1)) {
    const lines = []
    for (const line of block.split('\n')) {
      if (line && !line.startsWith('          ')) break
      lines.push(line.slice(10))
    }
    execFileSync('bash', ['-n'], { input: lines.join('\n').replace(/\$\{\{[\s\S]*?\}\}/g, '0'), stdio: ['pipe', 'pipe', 'pipe'] })
  }
})

test('push helper stops on rebase conflict without force push or conflict overrides', t => {
  const f = fixture(t)
  const log = path.join(f.root, 'git.log')
  fs.writeFileSync(path.join(f.root, 'bin/git'), '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >> "$GIT_LOG"\nexit 1\n', { mode: 0o755 })
  assert.throws(() => execFileSync('bash', [path.join(repository, 'scripts/lib/push-with-rebase.sh')], { cwd: f.root, env: { ...f.env, GIT_LOG: log }, stdio: 'pipe' }))
  assert.equal(fs.readFileSync(log, 'utf8'), 'push origin HEAD:main\npull --rebase origin main\n')
})
