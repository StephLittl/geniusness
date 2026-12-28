// Packs ../extension into public/geniusness-extension.zip so the app can serve it
// as a download. Runs before `vite` and `vite build` (see package.json).
// Plain Node, no dependencies, so it works on any build host.
//
// With --store it builds the Chrome Web Store upload instead: geniusness-extension-store.zip
// at the repo root, files at the top level of the zip, and the localhost entries taken
// out of the manifest (they're only for the unpacked dev copy). Run `npm run zip-extension-store`
// from the repo root.
import { readdirSync, readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const srcDir = join(here, '..', '..', 'extension')
const forStore = process.argv.includes('--store')
const outFile = forStore
  ? join(here, '..', '..', 'geniusness-extension-store.zip')
  : join(here, '..', 'public', 'geniusness-extension.zip')
// Files sit inside this folder in the zip, so unzipping gives one folder to pick in Chrome.
// The store wants manifest.json at the top level, so no folder there.
const prefix = forStore ? '' : 'geniusness-extension/'

const isLocalhost = (pattern) => /^https?:\/\/localhost[:/]/.test(pattern)
function storeManifest(buf) {
  const m = JSON.parse(buf.toString('utf8'))
  m.host_permissions = (m.host_permissions || []).filter((p) => !isLocalhost(p))
  for (const cs of m.content_scripts || []) cs.matches = cs.matches.filter((p) => !isLocalhost(p))
  return Buffer.from(JSON.stringify(m, null, 2) + '\n')
}
const SKIP = new Set(['.DS_Store', 'README.md'])

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function listFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name) || name.startsWith('.')) return []
    const full = join(dir, name)
    return statSync(full).isDirectory() ? listFiles(full) : [full]
  })
}

// DOS date/time for the zip headers
function dosDateTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  }
}

const locals = []
const centrals = []
let offset = 0
const { time, date } = dosDateTime(new Date())

for (const file of listFiles(srcDir).sort()) {
  const rel = relative(srcDir, file).split('\\').join('/')
  const name = Buffer.from(`${prefix}${rel}`)
  const data = forStore && rel === 'manifest.json' ? storeManifest(readFileSync(file)) : readFileSync(file)
  const compressed = deflateRawSync(data)
  const crc = crc32(data)

  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4) // version needed
  local.writeUInt16LE(0x0800, 6) // UTF-8 names
  local.writeUInt16LE(8, 8) // deflate
  local.writeUInt16LE(time, 10)
  local.writeUInt16LE(date, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(compressed.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(name.length, 26)
  local.writeUInt16LE(0, 28)

  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4) // version made by
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(0x0800, 8)
  central.writeUInt16LE(8, 10)
  central.writeUInt16LE(time, 12)
  central.writeUInt16LE(date, 14)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(compressed.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(name.length, 28)
  central.writeUInt32LE(offset, 42)

  locals.push(local, name, compressed)
  centrals.push(central, name)
  offset += local.length + name.length + compressed.length
}

const centralBuf = Buffer.concat(centrals)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0)
end.writeUInt16LE(centrals.length / 2, 8)
end.writeUInt16LE(centrals.length / 2, 10)
end.writeUInt32LE(centralBuf.length, 12)
end.writeUInt32LE(offset, 16)

mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, Buffer.concat([...locals, centralBuf, end]))
console.log(`Packed ${centrals.length / 2} extension files into ${relative(process.cwd(), outFile)}`)
