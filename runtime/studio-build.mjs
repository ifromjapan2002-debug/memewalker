// The iOS app serves files with its own URL scheme. Use local classic scripts
// to pass binary buffers to MediaPipe without fetch, XHR or network access.
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const output = join(root, '../dist/studio')
const wasm = join(dirname(fileURLToPath(import.meta.resolve('@mediapipe/tasks-vision'))), 'wasm')
const modelURL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
const sha256 = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'

async function wrap(buffer, name) {
  const lines = ['// Base64 transport for unmodified MediaPipe assets (Apache-2.0).', 'self.__mwBinary(' + buffer.length + ')']
  for (let pos = 0; pos < buffer.length; pos += 49152) {
    const chunk = buffer.subarray(pos, pos + 49152)
    lines.push('self.__mwBinary("' + chunk.toString('base64') + '")')
  }
  await writeFile(join(output, name + '.bytes.js'), lines.join('\n'))
}

const model = process.env.MW_POSE_FILE
  ? await readFile(process.env.MW_POSE_FILE)
  : execFileSync('curl', ['--proto', '=https', '--fail', '--silent', '--show-error', '--retry', '3', '--max-time', '90', modelURL], { maxBuffer: 6_000_000 })
if (createHash('sha256').update(model).digest('hex') !== sha256) throw Error('Unexpected Pose Landmarker Lite SHA-256')
await mkdir(output, {recursive:true})
await wrap(model, 'pose')
for (const key of ['vision_wasm_internal', 'vision_wasm_nosimd_internal']) {
  await copyFile(join(wasm, key + '.js'), join(output, key + '.js'))
  await wrap(await readFile(join(wasm, key + '.wasm')), key)
}
console.log('Offline Pose Landmarker Lite ready, SHA-256', sha256)
