/**
 * Atomic document writes.
 *
 * Both durable documents this plugin owns (overrides and settings) follow the
 * same rule: write a sibling temp file, fsync it, then rename it over the target.
 * A crash therefore leaves either the old document or the new one, never a
 * half-written file.
 *
 * @module dsh-plugin-manager/host/store/atomic
 */

import { mkdir, open, rename, unlink } from 'node:fs/promises'
import path from 'node:path'

/**
 * Replace one file atomically.
 *
 * @param filePath - the destination document.
 * @param payload - the complete new text.
 */
export async function writeDocumentAtomic(filePath: string, payload: string): Promise<void> {
  const directory = path.dirname(filePath)
  await mkdir(directory, { recursive: true })

  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  const handle = await open(temp, 'w')
  try {
    await handle.writeFile(payload, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await rename(temp, filePath)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}
