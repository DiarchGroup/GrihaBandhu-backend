import { Readable } from 'node:stream';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { NodeJsClient } from '@smithy/types';
import type { ObjectStorage, PutResult } from './object-storage.interface';

@Injectable()
export class S3Storage implements ObjectStorage, OnModuleInit {
  private readonly logger = new Logger(S3Storage.name);
  private readonly bucket: string;
  private readonly client: NodeJsClient<S3Client>;

  constructor(config: ConfigService) {
    this.bucket = config.getOrThrow<string>('storage.s3Bucket');
    this.client = new S3Client({
      region: config.getOrThrow<string>('storage.awsRegion'),
    });
  }

  // Best-effort reachability signal only — confirms the bucket exists and is
  // reachable, not that Put/Get/Delete actually work. Must never block boot;
  // a real failure surfaces as a 503 at generate time instead, same as
  // LocalDiskStorage.
  async onModuleInit(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      this.logger.error(
        `S3 bucket ${this.bucket} is not reachable — drawing generation will fail: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async put(key: string, data: Buffer): Promise<PutResult> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data }),
    );
    return { key, bytes: data.byteLength };
  }

  async openRead(key: string): Promise<Readable> {
    let body: Readable | undefined;
    try {
      ({ Body: body } = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      ));
    } catch (error) {
      if ((error as { name?: string }).name === 'NoSuchKey') {
        throw new NotFoundException('File not found');
      }
      throw error;
    }

    if (!(body instanceof Readable)) {
      throw new Error(`S3 GetObject for ${key} did not return a Readable body`);
    }
    return body;
  }

  async remove(key: string): Promise<void> {
    // S3 no-ops deleting a missing key, so "resolves even when already gone"
    // holds without extra handling.
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }
}
