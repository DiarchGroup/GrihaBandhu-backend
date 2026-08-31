import { randomUUID } from 'node:crypto';
import { constants as fsConstants, createReadStream } from 'node:fs';
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { Readable } from 'node:stream';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ObjectStorage, PutResult } from './object-storage.interface';

// Keys are built by the application (never taken from a request), so this is
// defence in depth rather than the primary control.
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/_.-]*$/;

@Injectable()
export class LocalDiskStorage implements ObjectStorage, OnModuleInit {
  private readonly logger = new Logger(LocalDiskStorage.name);
  private readonly root: string;
  private readonly isProduction: boolean;

  constructor(config: ConfigService) {
    this.root = config.getOrThrow<string>('storage.localRoot');
    this.isProduction = config.get<string>('app.nodeEnv') === 'production';
  }

  // A read-only or missing data directory must not stop the app from booting —
  // everything except drawing generation still works. A real write failure
  // surfaces as a 503 at generate time instead.
  async onModuleInit(): Promise<void> {
    try {
      await mkdir(this.root, { recursive: true });
      await access(this.root, fsConstants.W_OK);
    } catch (error) {
      this.logger.error(
        `Storage root ${this.root} is not writable — drawing generation will fail: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    // Until an S3 driver exists this directory IS the durable store, so a
    // checkout-relative root means every stored drawing is lost on the next
    // re-provision or fresh clone, and cannot be shared once there is more
    // than one instance. Logged rather than fatal: the app works fine today,
    // it just quietly won't tomorrow, and refusing to boot would take down a
    // running deployment over a config value that has always been this way.
    if (
      this.isProduction &&
      !path.relative(process.cwd(), this.root).startsWith('..')
    ) {
      this.logger.error(
        `Storage root ${this.root} is inside the working directory (${process.cwd()}). ` +
          'Stored drawings will not survive a re-provision or fresh clone. Set ' +
          'STORAGE_LOCAL_ROOT to an absolute path outside the deployed checkout.',
      );
    }
  }

  async put(key: string, data: Buffer): Promise<PutResult> {
    const full = this.resolveKey(key);
    await mkdir(path.dirname(full), { recursive: true });

    // Write to a sibling temp file and rename into place. rename() within one
    // directory is atomic, so a reader never sees a half-written file.
    const temp = `${full}.tmp-${randomUUID()}`;
    try {
      await writeFile(temp, data);
      await rename(temp, full);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }

    return { key, bytes: data.byteLength };
  }

  async openRead(key: string): Promise<Readable> {
    const full = this.resolveKey(key);
    try {
      await access(full, fsConstants.R_OK);
    } catch {
      throw new NotFoundException('File not found');
    }
    return createReadStream(full);
  }

  async remove(key: string): Promise<void> {
    await rm(this.resolveKey(key), { force: true });
  }

  private resolveKey(key: string): string {
    if (!KEY_PATTERN.test(key) || key.split('/').includes('..')) {
      throw new BadRequestException('Invalid storage key');
    }

    const full = path.resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) {
      throw new BadRequestException('Invalid storage key');
    }

    return full;
  }
}
