import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export function reserveReleaseTag(root = '.', target = 'HEAD') {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const commit = git('rev-parse', '--verify', target + '^{commit}')
  const checkoutTag = tag => {
    git('fetch', '--quiet', '--no-tags', 'origin', `refs/tags/${tag}:refs/tags/${tag}`)
    return tag
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const tags = new Map()
    for (const line of git('ls-remote', '--tags', 'origin').split('\n')) {
      const match = /^([a-f0-9]+)\s+refs\/tags\/(v\d+\.\d+\.\d+)(\^\{\})?$/.exec(line)
      if (match && (!tags.has(match[2]) || match[3])) tags.set(match[2], match[1])
    }
    const versions = [...tags.keys()].sort((a, b) => {
      const left = a.slice(1).split('.').map(Number), right = b.slice(1).split('.').map(Number)
      return right[0] - left[0] || right[1] - left[1] || right[2] - left[2]
    })
    const existing = versions.find(tag => tags.get(tag) === commit)
    if (existing) return checkoutTag(existing)
    let [major, minor, patch] = versions.length ? versions[0].slice(1).split('.').map(Number) : [1, 0, 0]
    if (++patch >= 100) { patch = 0; minor++ }
    if (minor >= 10) { minor = 0; major++ }
    const tag = `v${major}.${minor}.${patch}`
    try {
      git('push', '--porcelain', 'origin', `${commit}:refs/tags/${tag}`)
    } catch (error) {
      const reserved = git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)
      if (!reserved) throw error
      continue
    }
    return checkoutTag(tag)
  }
  throw new Error('版本号连续被其他发布占用，请重试')
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    console.log(reserveReleaseTag(path.resolve(process.argv[2] || '.'), process.argv[3] || 'HEAD'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
