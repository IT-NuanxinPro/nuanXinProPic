import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { releaseStatistics } from '../../lib/timestamps.mjs'

const require = createRequire(import.meta.url)
const { generateFrontendData } = require('../../process-metadata.js')

function decode(value) {
  const source = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='
  const target = 'QWERTYUIOPASDFGHJKLZXCVBNMqwertyuiopasdfghjklzxcvbnm5678901234-_.'
  const mapped = [...value.blob.slice(3)].reverse().map(char => source[target.indexOf(char)]).join('')
  return JSON.parse(Buffer.from(mapped, 'base64').toString())
}

test('instant regeneration preserves scheduled identity, batch membership, hash and publication time', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduled-metadata-'))
  const cwd = process.cwd()
  t.after(() => {
    process.chdir(cwd)
    fs.rmSync(root, { recursive: true, force: true })
  })
  process.chdir(root)
  const relativePath = 'wallpaper/desktop/风景/已预约-batch-file.jpg'
  fs.mkdirSync(path.dirname(relativePath), { recursive: true })
  fs.writeFileSync(relativePath, 'fixture')
  const record = {
    id: 'desktop-batch-file', batchId: 'batch-id', batchSize: 1, fileId: 'file-id',
    filename: '已预约-batch-file.jpg', category: '风景', createdAt: '2026-12-12T01:00:00.000Z',
    cdnTag: 'v0.0.0-schedule-batch-id', sha256: 'a'.repeat(64), size: 7, format: 'jpeg',
    ai: { displayTitle: '远山', description: '日出群山', keywords: ['山峰'] },
    resolution: { width: 1920, height: 1080 }, gitBlobs: { [relativePath]: 'b'.repeat(40) },
  }
  const metadata = { desktop: { series: 'desktop', images: { [relativePath]: record } } }
  fs.writeFileSync('stats.json', JSON.stringify({ total: { video: 72 }, releases: [{ tag: record.cdnTag, added: { desktop: 1 } }] }))
  generateFrontendData(metadata, path.join(root, 'data'), 'v1.5.21')
  for (const file of ['data/desktop.json', 'data/desktop/latest.json', 'data/desktop/风景.json']) {
    const [item] = decode(JSON.parse(fs.readFileSync(file)))
    assert.equal(item.id, record.id)
    assert.equal(item.batchId, record.batchId)
    assert.equal(item.batchSize, record.batchSize)
    assert.equal(item.fileId, record.fileId)
    assert.equal(item.sha, record.sha256)
    assert.equal(item.createdAt, record.createdAt)
    assert.equal(item.cdnTag, record.cdnTag)
  }
  assert.deepEqual(metadata.desktop.images[relativePath], record)
  const stats = JSON.parse(fs.readFileSync('stats.json'))
  assert.equal(stats.total.video, 72)
  assert.deepEqual(stats.releases[0].added, { desktop: 1 })
})

test('instant release increments exclude previously published scheduled images', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scheduled-stats-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'user.name', 'Test')
  const add = (name, tag) => {
    const target = path.join(root, 'wallpaper/desktop/风景', name)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, name)
    fs.appendFileSync(path.join(root, 'timestamps-backup-all.txt'), `desktop|风景/${name}|100|${tag}\n`)
    git('add', '.')
    git('commit', '-qm', name)
    git('tag', tag)
  }
  add('旧图.jpg', 'v1.5.20')
  add('预约图.jpg', 'v0.0.0-schedule-batch-one')
  add('即时图.jpg', 'v1.5.21')
  const stats = releaseStatistics(root, 'v1.5.21')
  assert.equal(stats.previousTag, 'v1.5.20')
  assert.deepEqual(stats.total, { desktop: 3, mobile: 0, avatar: 0 })
  assert.deepEqual(stats.added, { desktop: 1, mobile: 0, avatar: 0 })
})
