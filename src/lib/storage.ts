// File storage for saved copies of tracked client videos. Any S3-compatible bucket works
// (Railway Buckets, Cloudflare R2, AWS S3). Server side only.
import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface Store {
  put(key: string, body: ReadableStream<Uint8Array> | Uint8Array, contentType: string): Promise<void>;
  signedUrl(key: string, seconds: number): Promise<string>;
  remove(key: string): Promise<void>;
}

function env(...names: string[]) {
  for (const n of names) {
    const v = process.env[n]?.trim();
    if (v) return v;
  }
  return '';
}

export function storageSettings() {
  return {
    bucket: env('S3_BUCKET'),
    endpoint: env('S3_ENDPOINT'),
    region: env('S3_REGION') || 'auto',
    accessKeyId: env('S3_ACCESS_KEY_ID'),
    secretAccessKey: env('S3_SECRET_ACCESS_KEY'),
    forcePathStyle: env('S3_FORCE_PATH_STYLE') === 'true',
  };
}

let testStore: Store | null | undefined;
/** Tests only: swap in a fake store, or pass undefined to go back to the real settings. */
export function setStoreForTests(s: Store | null | undefined) {
  testStore = s;
}

let cached: { sig: string; store: Store } | null = null;

/** The configured bucket, or null when storage is not set up (videos then play through TikTok only). */
export function getStore(): Store | null {
  if (testStore !== undefined) return testStore;
  const s = storageSettings();
  if (!s.bucket || !s.accessKeyId || !s.secretAccessKey) return null;
  const sig = JSON.stringify(s);
  if (cached?.sig === sig) return cached.store;
  const client = new S3Client({
    region: s.region,
    endpoint: s.endpoint || undefined,
    forcePathStyle: s.forcePathStyle,
    credentials: { accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey },
  });
  const store: Store = {
    async put(key, body, contentType) {
      const data = body instanceof Uint8Array ? body : Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>);
      await new Upload({ client, params: { Bucket: s.bucket, Key: key, Body: data, ContentType: contentType } }).done();
    },
    signedUrl(key, seconds) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket: s.bucket, Key: key }), { expiresIn: seconds });
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: s.bucket, Key: key }));
    },
  };
  cached = { sig, store };
  return store;
}
