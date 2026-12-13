/**
 * A minimal, dependency-free ZIP reader.
 *
 * Only what installing a skill needs: locate the central directory, walk its
 * entries, and inflate the stored or deflated payloads. Anything a skill archive
 * should never contain (zip64, encryption, unknown compression, path escapes) is
 * rejected with a message naming the offending entry, because a silent skip
 * would install a half-empty skill.
 *
 * @module dsh-plugin-manager/host/archive/zip
 */

import { inflateRawSync } from 'node:zlib'
import { ZIP_LIMITS } from '../../shared/constants.js'

/** One expanded archive member. */
export interface ZipEntry {
  /** Archive-relative path using `/`, no leading slash. */
  readonly path: string
  readonly data: Buffer
}

/** Limits applied while expanding. */
export interface ZipLimits {
  readonly maxEntries: number
  readonly maxTotalBytes: number
  readonly maxEntryBytes: number
}

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50

/** Locate the End of Central Directory record, scanning back over the comment. */
function findEndOfCentralDirectory(buffer: Buffer): number {
  const minimum = 22
  if (buffer.length < minimum) throw new Error('zip: archive is too small to be valid')
  const lowerBound = Math.max(0, buffer.length - minimum - 0xffff)
  for (let offset = buffer.length - minimum; offset >= lowerBound; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset
  }
  throw new Error('zip: end-of-central-directory record not found')
}

/**
 * Expand a ZIP archive held in memory.
 *
 * @param buffer - the archive bytes.
 * @param limits - expansion ceilings; defaults come from the shared constants.
 * @returns the expanded entries in central-directory order.
 */
export function readZip(buffer: Buffer, limits: Partial<ZipLimits> = {}): ZipEntry[] {
  const effective: ZipLimits = {
    maxEntries: limits.maxEntries ?? ZIP_LIMITS.maxEntries,
    maxTotalBytes: limits.maxTotalBytes ?? ZIP_LIMITS.maxTotalBytes,
    maxEntryBytes: limits.maxEntryBytes ?? ZIP_LIMITS.maxEntryBytes,
  }

  const eocd = findEndOfCentralDirectory(buffer)

  // zip64 locator immediately precedes the EOCD when present.
  if (eocd >= 20 && buffer.readUInt32LE(eocd - 20) === ZIP64_LOCATOR_SIGNATURE) {
    throw new Error('zip: zip64 archives are not supported')
  }

  const entryCount = buffer.readUInt16LE(eocd + 10)
  if (entryCount > effective.maxEntries) {
    throw new Error(`zip: ${entryCount} entries exceeds the ${effective.maxEntries} entry limit`)
  }
  const centralSize = buffer.readUInt32LE(eocd + 12)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  if (centralOffset + centralSize > buffer.length) {
    throw new Error('zip: central directory lies outside the archive')
  }

  const entries: ZipEntry[] = []
  let total = 0
  let cursor = centralOffset

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length) throw new Error('zip: truncated central directory entry')
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error(`zip: bad central directory signature at entry ${index}`)
    }

    const flags = buffer.readUInt16LE(cursor + 8)
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const uncompressedSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const nameStart = cursor + 46
    if (nameStart + nameLength > buffer.length) throw new Error('zip: truncated entry name')
    const rawName = buffer.toString('utf8', nameStart, nameStart + nameLength)
    const next = nameStart + nameLength + extraLength + commentLength

    const name = validateEntryName(rawName)

    // Directories carry no data of their own.
    if (!name.endsWith('/')) {
      // Bit 0 marks traditional encryption.
      if ((flags & 0x0001) !== 0) throw new Error(`zip: entry "${name}" is encrypted`)
      if (uncompressedSize > effective.maxEntryBytes) {
        throw new Error(`zip: entry "${name}" exceeds the ${effective.maxEntryBytes} byte limit`)
      }
      total += uncompressedSize
      if (total > effective.maxTotalBytes) {
        throw new Error(`zip: expanded size exceeds the ${effective.maxTotalBytes} byte limit`)
      }

      const data = inflateEntry(buffer, localOffset, method, compressedSize, uncompressedSize, name)
      entries.push({ path: name, data })
    }

    cursor = next
  }

  if (entries.length === 0) throw new Error('zip: archive contains no files')
  return entries
}

/** Validate and normalize one archive path, rejecting anything that escapes. */
function validateEntryName(rawName: string): string {
  const name = rawName.replace(/\\/g, '/')
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) {
    throw new Error(`zip: entry "${rawName}" uses an absolute path`)
  }
  const segments = name.split('/')
  if (segments.some((segment) => segment === '..')) {
    throw new Error(`zip: entry "${rawName}" escapes the archive root`)
  }
  return segments.filter((segment) => segment !== '' && segment !== '.').join('/')
}

/** Extract and decompress one member. */
function inflateEntry(
  buffer: Buffer,
  localOffset: number,
  method: number,
  compressedSize: number,
  uncompressedSize: number,
  name: string,
): Buffer {
  if (localOffset + 30 > buffer.length) throw new Error(`zip: entry "${name}" has a bad local header`)
  if (buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
    throw new Error(`zip: entry "${name}" has a bad local header signature`)
  }
  const localNameLength = buffer.readUInt16LE(localOffset + 26)
  const localExtraLength = buffer.readUInt16LE(localOffset + 28)
  const dataStart = localOffset + 30 + localNameLength + localExtraLength
  const dataEnd = dataStart + compressedSize
  if (dataEnd > buffer.length) throw new Error(`zip: entry "${name}" is truncated`)

  const payload = buffer.subarray(dataStart, dataEnd)
  if (method === 0) return Buffer.from(payload)
  if (method === 8) {
    const inflated = inflateRawSync(payload)
    if (inflated.length !== uncompressedSize) {
      throw new Error(`zip: entry "${name}" inflated to an unexpected size`)
    }
    return inflated
  }
  throw new Error(`zip: entry "${name}" uses unsupported compression method ${method}`)
}
