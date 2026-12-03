import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ValidationError } from '@codx/shared';

const execFileAsync = promisify(execFile);

export interface GgufInspectionResult {
  filename: string;
  filePath: string;
  sizeBytes: number;
  sha256: string;
  magicValid: boolean;
  version: number;
  tensorCount: number;
  kvCount: number;
  architecture: string | null;
  quantization: string | null;
  metadata: Record<string, unknown>;
  hardware: {
    platform: string;
    arch: string;
    cpuCount: number;
    totalRamGb: number;
    freeRamGb: number;
  };
  runtimeDetection: {
    installedRuntime: string | null;
    canLoadModel: boolean;
    reason: string;
  };
  compatibility: {
    compatible: boolean;
    estimatedRamRequiredGb: number;
    warnings: string[];
  };
  status: 'imported' | 'inspected' | 'compatible' | 'incompatible' | 'loaded' | 'inference_tested';
}

const GGUF_MAGIC = 0x46554747; // 'GGUF' little-endian

class BinaryCursor {
  private offset = 0;
  constructor(private buf: Buffer) {}

  remaining(): number {
    return this.buf.length - this.offset;
  }

  readUInt32(): number {
    const val = this.buf.readUInt32LE(this.offset);
    this.offset += 4;
    return val;
  }

  readInt32(): number {
    const val = this.buf.readInt32LE(this.offset);
    this.offset += 4;
    return val;
  }

  readUInt64(): number {
    const val = Number(this.buf.readBigUInt64LE(this.offset));
    this.offset += 8;
    return val;
  }

  readInt64(): number {
    const val = Number(this.buf.readBigInt64LE(this.offset));
    this.offset += 8;
    return val;
  }

  readFloat32(): number {
    const val = this.buf.readFloatLE(this.offset);
    this.offset += 4;
    return val;
  }

  readFloat64(): number {
    const val = this.buf.readDoubleLE(this.offset);
    this.offset += 8;
    return val;
  }

  readUInt8(): number {
    const val = this.buf.readUInt8(this.offset);
    this.offset += 1;
    return val;
  }

  readInt8(): number {
    const val = this.buf.readInt8(this.offset);
    this.offset += 1;
    return val;
  }

  readUInt16(): number {
    const val = this.buf.readUInt16LE(this.offset);
    this.offset += 2;
    return val;
  }

  readInt16(): number {
    const val = this.buf.readInt16LE(this.offset);
    this.offset += 2;
    return val;
  }

  readString(): string {
    const len = this.readUInt64();
    if (len < 0 || len > this.remaining() || len > 1_000_000) {
      throw new ValidationError(`Invalid GGUF string length: ${len}`);
    }
    const str = this.buf.toString('utf8', this.offset, this.offset + len);
    this.offset += len;
    return str;
  }

  readValue(valueType: number): unknown {
    switch (valueType) {
      case 0: return this.readUInt8();
      case 1: return this.readInt8();
      case 2: return this.readUInt16();
      case 3: return this.readInt16();
      case 4: return this.readUInt32();
      case 5: return this.readInt32();
      case 6: return this.readFloat32();
      case 7: return this.readUInt8() !== 0;
      case 8: return this.readString();
      case 9: {
        const elemType = this.readUInt32();
        const count = this.readUInt64();
        const arr: unknown[] = [];
        for (let i = 0; i < Math.min(count, 64); i++) {
          arr.push(this.readValue(elemType));
        }
        // Skip remaining elements if array is huge (e.g. tokenizer vocab)
        if (count > 64) {
          for (let i = 64; i < count; i++) {
            this.readValue(elemType);
          }
          return `[Array(${count})]`;
        }
        return arr;
      }
      case 10: return this.readUInt64();
      case 11: return this.readInt64();
      case 12: return this.readFloat64();
      default:
        throw new ValidationError(`Unsupported GGUF metadata value type: ${valueType}`);
    }
  }
}

export async function detectLocalGgufRuntime(): Promise<{
  installedRuntime: string | null;
  canLoadModel: boolean;
  reason: string;
}> {
  for (const bin of ['llama-cli', 'llama-server', 'ollama']) {
    try {
      await execFileAsync(bin, ['--version'], { timeout: 2000 });
      return {
        installedRuntime: bin,
        canLoadModel: true,
        reason: `Detected local runtime "${bin}" on PATH`,
      };
    } catch {
      // Try next binary
    }
  }
  return {
    installedRuntime: null,
    canLoadModel: false,
    reason: 'No local GGUF inference runtime (llama-cli, llama-server, or ollama) detected on PATH',
  };
}

export async function inspectGgufFile(filePath: string): Promise<GgufInspectionResult> {
  const stat = await fs.stat(filePath);
  const handle = await fs.open(filePath, 'r');
  let headerBuf: Buffer;
  try {
    const readSize = Math.min(stat.size, 1024 * 1024);
    headerBuf = Buffer.alloc(readSize);
    await handle.read(headerBuf, 0, readSize, 0);
  } finally {
    await handle.close();
  }

  if (headerBuf.length < 24) {
    throw new ValidationError('File is too small to be a valid GGUF binary');
  }

  const cursor = new BinaryCursor(headerBuf);
  const magic = cursor.readUInt32();
  if (magic !== GGUF_MAGIC) {
    throw new ValidationError(`Invalid GGUF magic header (expected 0x46554747, got 0x${magic.toString(16)})`);
  }

  const version = cursor.readUInt32();
  const tensorCount = cursor.readUInt64();
  const kvCount = cursor.readUInt64();

  const metadata: Record<string, unknown> = {};
  const maxKvToParse = Math.min(kvCount, 200);
  for (let i = 0; i < maxKvToParse; i++) {
    if (cursor.remaining() < 12) break;
    const key = cursor.readString();
    const valType = cursor.readUInt32();
    metadata[key] = cursor.readValue(valType);
  }

  const hash = crypto.createHash('sha256');
  const fullStream = await fs.readFile(filePath);
  hash.update(fullStream);
  const sha256 = hash.digest('hex');

  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(2));
  const estimatedRamRequiredGb = Number(((stat.size * 1.25) / 1024 ** 3).toFixed(3));
  const runtimeDetection = await detectLocalGgufRuntime();

  const warnings: string[] = [];
  const compatible = freeRamGb >= estimatedRamRequiredGb || stat.size < os.freemem();
  if (!compatible) {
    warnings.push(`Estimated RAM required (${estimatedRamRequiredGb} GB) exceeds free RAM (${freeRamGb} GB)`);
  }
  if (!runtimeDetection.installedRuntime) {
    warnings.push(runtimeDetection.reason);
  }

  const architecture = typeof metadata['general.architecture'] === 'string' ? metadata['general.architecture'] : null;
  const quantization =
    typeof metadata['general.file_type'] === 'number' || typeof metadata['general.file_type'] === 'string'
      ? String(metadata['general.file_type'])
      : null;

  return {
    filename: path.basename(filePath),
    filePath,
    sizeBytes: stat.size,
    sha256,
    magicValid: true,
    version,
    tensorCount,
    kvCount,
    architecture,
    quantization,
    metadata,
    hardware: {
      platform: os.platform(),
      arch: os.arch(),
      cpuCount: os.cpus().length,
      totalRamGb,
      freeRamGb,
    },
    runtimeDetection,
    compatibility: {
      compatible,
      estimatedRamRequiredGb,
      warnings,
    },
    status: compatible ? 'compatible' : 'incompatible',
  };
}
