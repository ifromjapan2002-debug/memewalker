// Only decode requested archive members. Bytes never leave the WebView and paths
// are lookup keys, never URLs or filesystem paths.
import { inflateSync } from 'fflate'

export const MB = 1024 * 1024
export const extension = path => path.split('.').pop().toLowerCase()

function requireZip(ok) {
  if (!ok) throw Error('破損または未対応の ZIP です。暗号化・分割・ZIP64 は非対応です。')
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1
  return n
})

function crc32(data) {
  let crc = -1
  for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
  return (~crc) >>> 0
}

function canonical(path, relative = false) {
  path = path.normalize('NFC').replaceAll('\\', '/')
  if (/^\/|[\x00-\x1f:]/.test(path)) throw Error('素材のパスが不正です')
  const parts = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (!relative || !parts.pop()) throw Error('ZIP 外の参照はできません')
  }
  return parts.join('/')
}

function namesFor(bytes, utf8) {
  const names = []
  for (const encoding of utf8 ? ['utf-8'] : ['utf-8', 'shift_jis', 'gb18030']) {
    let name
    try { name = new TextDecoder(encoding, { fatal: true }).decode(bytes) } catch { continue }
    names.push(canonical(name))
  }
  requireZip(names.length)
  return [...new Set(names)]
}

export function readArchive(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = i => data.getUint16(i, true)
  const u32 = i => data.getUint32(i, true)
  let end = bytes.length - 22
  const lower = Math.max(end - 65535, 0)
  while (end >= lower && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--
  requireZip(end >= lower && !u32(end + 4) && u16(end + 8) === u16(end + 10))
  const count = u16(end + 10)
  let cursor = u32(end + 16)
  const start = cursor
  requireZip(cursor + u32(end + 12) === end)
  if (count > 2000) throw Error('ZIP は 2000 ファイルまでです')
  const files = []
  let total = 0
  for (let i = 0; i < count; i++) {
    requireZip(cursor + 46 <= end && u32(cursor) === 0x02014b50)
    const flags = u16(cursor + 8), method = u16(cursor + 10)
    const crc = u32(cursor + 16), compressed = u32(cursor + 20), size = u32(cursor + 24)
    const length = u16(cursor + 28), local = u32(cursor + 42)
    total += size
    if (size > 100 * MB || total > 160 * MB) throw Error('展開後は 1 ファイル 100 MB、合計 160 MB までです')
    requireZip(!(flags & 1) && [0, 8].includes(method) && length > 0 && length <= 2048)
    requireZip(local + 30 <= start && u32(local) === 0x04034b50 &&
      u16(local + 6) === flags && u16(local + 8) === method && u16(local + 26) === length)
    const offset = local + 30 + length + u16(local + 28)
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + length)
    requireZip(offset + compressed <= start && nameBytes.every((b, j) => b === bytes[local + 30 + j]))
    const names = namesFor(nameBytes, flags & 2048)
    cursor += 46 + length + u16(cursor + 30) + u16(cursor + 32)
    if (!size || names[0].startsWith('__MACOSX/') || /(^|\/)\._/.test(names[0])) continue
    files.push({
      name: names[0], names, size,
      read() {
        const raw = bytes.subarray(offset, offset + compressed)
        // Supply a fixed output buffer: a lying directory cannot force an unbounded allocation.
        const result = method ? inflateSync(raw, { out: new Uint8Array(size + 1) }) : raw.slice()
        requireZip(result.length === size && crc32(result) === crc)
        return result.byteLength === result.buffer.byteLength ? result : result.slice()
      }
    })
  }
  requireZip(cursor === end)
  return files
}

export async function members(file) {
  if (!file || !file.size || file.size > 100 * MB) throw Error('素材は 0 バイト超、100 MB 以下を選択してください')
  const data = new Uint8Array(await file.arrayBuffer())
  return extension(file.name) === 'zip' ? readArchive(data)
    : [{ name: file.name, names: [file.name], size: file.size, read: () => data }]
}

// Resolve relative paths under all plausible ZIP encodings. Fall back to a
// basename only when unambiguous, for exports flattened by mobile file pickers.
export function textureFor(files, model, path) {
  if (/^[\\/]/.test(path)) throw Error('素材の絶対パスは使えません')
  const keys = model.names.map(n => canonical(n.slice(0, n.lastIndexOf('/') + 1) + path, true))
  const index = project => files.filter(f => f.names.some(n => keys.some(k => project(n) === project(k))))
  for (const project of [s => s, s => s.toLowerCase(), s => s.split('/').pop().toLowerCase()]) {
    const matches = index(project)
    if (matches.length === 1) return matches[0]
    if (matches.length > 1) break
  }
}
