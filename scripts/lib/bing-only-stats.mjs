import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export function updateBingStats(stats, bing, { tag, date, previous, now = Math.floor(Date.now() / 1000) }) {
  if (!stats.total || !Array.isArray(stats.releases) || !Number.isSafeInteger(bing.total) || bing.total < 0 || !Number.isSafeInteger(previous) || previous < 0)
    throw new Error('Bing统计或现有stats.json无效，停止以保留静态统计')
  const release = { tag, date, added: { desktop: 0, mobile: 0, avatar: 0, bing: bing.total - previous }, publisher: 'github-actions[bot]' }
  return { ...stats, total: { ...stats.total, bing: bing.total }, lastUpdated: now, releases: [release, ...stats.releases] }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [tag, date, previous] = process.argv.slice(2)
  const stats = JSON.parse(fs.readFileSync('stats.json', 'utf8'))
  const bing = JSON.parse(fs.readFileSync('bing/meta/index.json', 'utf8'))
  fs.writeFileSync('stats.json', JSON.stringify(updateBingStats(stats, bing, { tag, date, previous: Number(previous) }), null, 2) + '\n')
}
