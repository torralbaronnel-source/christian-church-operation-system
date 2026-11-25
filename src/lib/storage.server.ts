// Cloudflare R2 file storage (S3-compatible API).
// Keys come from env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
// R2_BUCKET, R2_ENDPOINT (optional) and R2_PUBLIC_URL (optional).

export type StorageConfig = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  publicUrl: string;
};

/** Read the R2 settings, or throw a message naming the missing variable. */
export function storageConfig(): StorageConfig {
  const accountId = process.env["R2_ACCOUNT_ID"]?.trim() ?? "";
  const accessKeyId = process.env["R2_ACCESS_KEY_ID"]?.trim() ?? "";
  const secretAccessKey = process.env["R2_SECRET_ACCESS_KEY"]?.trim() ?? "";
  const bucket = process.env["R2_BUCKET"]?.trim() ?? "";
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("File storage is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET.");
  }
  // The bucket is added to every request path, so the endpoint must be the account
  // host only. A pasted endpoint often ends with the bucket name or a slash; drop
  // any path so the bucket is never sent twice.
  const rawEndpoint = process.env["R2_ENDPOINT"]?.trim() || `https://${accountId}.r2.cloudflarestorage.com`;
  const parsedEndpoint = new URL(rawEndpoint);
  const endpoint = parsedEndpoint.origin;
  const publicUrl = (process.env["R2_PUBLIC_URL"]?.trim() ?? "").replace(/\/+$/, "");
  return { accountId, accessKeyId, secretAccessKey, bucket, endpoint, publicUrl };
}

/** True when the upload settings are present, so the UI can explain itself. */
export function storageConfigured(): boolean {
  if (boundBucket) return true;
  try {
    storageConfig();
    return true;
  } catch {
    return false;
  }
}

/**
 * The worker's own handle on the bucket, when one is bound to it.
 *
 * A binding needs no key pair and never expires, so it is preferred whenever it
 * is present; the signed S3 calls stay as the fallback for every other place
 * this module runs (the app server, scripts and tests).
 */
export type ObjectBucket = {
  put: (
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ) => Promise<unknown>;
  get: (key: string) => Promise<{
    arrayBuffer: () => Promise<ArrayBuffer>;
    httpMetadata?: { contentType?: string };
    httpEtag?: string;
  } | null>;
  delete?: (key: string) => Promise<unknown>;
  list?: (options?: { prefix?: string; cursor?: string; limit?: number }) => Promise<{
    objects: { key: string; size?: number }[];
    truncated?: boolean;
    cursor?: string;
  }>;
};

let boundBucket: ObjectBucket | null = null;

/** Hand this module the worker's bucket binding. */
export function bindBucket(bucket: ObjectBucket | null): void {
  boundBucket = bucket;
}

const encoder = new TextEncoder();

async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(key: Uint8Array, value: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey("raw", key as unknown as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", imported, encoder.encode(value));
  return new Uint8Array(signed);
}

async function signingKey(secret: string, date: string, region: string, service: string): Promise<Uint8Array> {
  const day = await hmac(encoder.encode(`AWS4${secret}`), date);
  const scope = await hmac(day, region);
  const svc = await hmac(scope, service);
  return hmac(svc, "aws4_request");
}

/** Encode one path segment the way S3 expects it (RFC 3986). */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function canonicalPath(bucket: string, key: string): string {
  return `/${[bucket, ...key.split("/")].map(encodeSegment).join("/")}`;
}

/** A storage key that is unique, lower-case and safe for a URL. */
export function storageKey(prefix: string, fileName: string): string {
  const base = fileName
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(-60) || "file";
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const random = crypto.randomUUID().slice(0, 8);
  return `${prefix.replace(/^\/+|\/+$/g, "")}/${stamp}-${random}-${base}`;
}

/** SigV4 PUT of one object, signed for the `auto` R2 region. */
export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  if (boundBucket) {
    await boundBucket.put(key, body, { httpMetadata: { contentType } });
    return;
  }
  const config = storageConfig();
  const host = new URL(config.endpoint).host;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(body);

  const headers: Record<string, string> = {
    host,
    "content-type": contentType,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const signedHeaders = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaders.map((name) => `${name}:${headers[name]}\n`).join("");
  const canonicalRequest = [
    "PUT",
    canonicalPath(config.bucket, key),
    "",
    canonicalHeaders,
    signedHeaders.join(";"),
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const signature = [...(await hmac(await signingKey(config.secretAccessKey, dateStamp, "auto", "s3"), stringToSign))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const response = await fetch(`${config.endpoint}${canonicalPath(config.bucket, key)}`, {
    method: "PUT",
    headers: {
      ...headers,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders.join(";")}, Signature=${signature}`,
    },
    body: body as unknown as BodyInit,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Storage upload failed (${response.status}). ${detail.slice(0, 160)}`.trim());
  }
}

/** SigV4 GET of one object. Returns null when the object does not exist. */
export async function getObject(
  key: string,
): Promise<{ body: ArrayBuffer; contentType: string; etag: string | null } | null> {
  if (boundBucket) {
    const stored = await boundBucket.get(key);
    if (!stored) return null;
    return {
      body: await stored.arrayBuffer(),
      contentType: stored.httpMetadata?.contentType ?? "application/octet-stream",
      etag: stored.httpEtag ?? null,
    };
  }
  const config = storageConfig();
  const host = new URL(config.endpoint).host;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(new Uint8Array(0));

  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const signedHeaders = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaders.map((name) => `${name}:${headers[name]}\n`).join("");
  const canonicalRequest = [
    "GET",
    canonicalPath(config.bucket, key),
    "",
    canonicalHeaders,
    signedHeaders.join(";"),
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const signature = [...(await hmac(await signingKey(config.secretAccessKey, dateStamp, "auto", "s3"), stringToSign))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const response = await fetch(`${config.endpoint}${canonicalPath(config.bucket, key)}`, {
    method: "GET",
    headers: {
      ...headers,
      authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders.join(";")}, Signature=${signature}`,
    },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Storage read failed (${response.status}). ${detail.slice(0, 160)}`.trim());
  }
  return {
    body: await response.arrayBuffer(),
    contentType: response.headers.get("content-type") ?? "application/octet-stream",
    etag: response.headers.get("etag"),
  };
}

/** The URL a browser can use for the stored object. */
export function publicObjectUrl(key: string): string {
  const publicUrl = (process.env["R2_PUBLIC_URL"]?.trim() ?? "").replace(/\/+$/, "");
  if (!publicUrl) {
    throw new Error("R2_PUBLIC_URL is not set, so uploaded files have no public address. Add the bucket's public URL.");
  }
  return `${publicUrl}/${key.split("/").map(encodeSegment).join("/")}`;
}

/**
 * A link to one object that stops working on its own.
 *
 * A public address is fine for a profile photo and wrong for a counselling
 * attachment: anybody who sees the link keeps it forever. This signs the same
 * object with the bucket key instead, so the address expires after `expiresIn`
 * seconds even if it is copied, pasted or forwarded.
 *
 * Returns null when the worker only holds the bucket binding and no key pair —
 * in that case the caller streams the file through its own guarded endpoint,
 * which never hands out an address at all.
 */
export async function presignedGetUrl(key: string, expiresIn = 900): Promise<string | null> {
  if (boundBucket && !hasKeyPair()) return null;
  const config = storageConfig();
  const host = new URL(config.endpoint).host;
  const amzDate = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(Math.max(60, Math.min(expiresIn, 604800))),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((name) => `${encodeSegment(name)}=${encodeSegment(query[name] ?? "")}`)
    .join("&");
  const canonicalRequest = [
    "GET",
    canonicalPath(config.bucket, key),
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = [
    ...(await hmac(await signingKey(config.secretAccessKey, dateStamp, "auto", "s3"), stringToSign)),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${config.endpoint}${canonicalPath(config.bucket, key)}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** True when the S3 key pair is present, so a presigned link can be made. */
function hasKeyPair(): boolean {
  try {
    storageConfig();
    return true;
  } catch {
    return false;
  }
}

/** One stored file, as a listing reports it. */
export type StoredObject = { key: string; size: number };

/** A signed request header set for one S3 call, built the same way every time. */
async function signedHeaders(
  method: string,
  canonicalUri: string,
  canonicalQuery: string,
  extra: Record<string, string>,
): Promise<Record<string, string>> {
  const config = storageConfig();
  const host = new URL(config.endpoint).host;
  const amzDate = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(new Uint8Array(0));

  const headers: Record<string, string> = {
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...extra,
  };
  const signedNames = Object.keys(headers).sort();
  const canonicalHeaders = signedNames.map((name) => `${name}:${headers[name]}\n`).join("");
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedNames.join(";"),
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = [
    ...(await hmac(await signingKey(config.secretAccessKey, dateStamp, "auto", "s3"), stringToSign)),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedNames.join(";")}, Signature=${signature}`,
  };
}

/**
 * Every object under a prefix, oldest call first.
 *
 * The worker holds the bucket directly, so listing is one call there. Elsewhere
 * the same listing goes out as a signed S3 request. An empty prefix returns an
 * empty list rather than throwing, because a tenant may simply own no files.
 */
export async function listObjects(prefix: string): Promise<StoredObject[]> {
  if (boundBucket) {
    if (!boundBucket.list) return [];
    const found: StoredObject[] = [];
    let cursor: string | undefined;
    do {
      const page = await boundBucket.list({ prefix, ...(cursor ? { cursor } : {}), limit: 1000 });
      for (const object of page.objects) {
        found.push({ key: object.key, size: object.size ?? 0 });
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return found;
  }

  const config = storageConfig();
  const found: StoredObject[] = [];
  let token: string | undefined;
  do {
    const query: Record<string, string> = { "list-type": "2", prefix };
    if (token) query["continuation-token"] = token;
    const canonicalQuery = Object.keys(query)
      .sort()
      .map((name) => `${encodeSegment(name)}=${encodeSegment(query[name] ?? "")}`)
      .join("&");
    const headers = await signedHeaders(
      "GET",
      canonicalPath(config.bucket, ""),
      canonicalQuery,
      {},
    );
    const response = await fetch(
      `${config.endpoint}${canonicalPath(config.bucket, "")}?${canonicalQuery}`,
      { headers },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Storage listing failed (${response.status}). ${detail.slice(0, 160)}`.trim());
    }
    const xml = await response.text();
    for (const match of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const block = match[1] ?? "";
      const key = block.match(/<Key>([\s\S]*?)<\/Key>/)?.[1] ?? "";
      const size = Number(block.match(/<Size>(\d+)<\/Size>/)?.[1] ?? 0);
      if (key) found.push({ key, size });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
      ? xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1]
      : undefined;
  } while (token);
  return found;
}

/** Remove one stored file. Removing a file that is already gone is not an error. */
export async function deleteObject(key: string): Promise<void> {
  if (boundBucket?.delete) {
    await boundBucket.delete(key);
    return;
  }
  const config = storageConfig();
  const headers = await signedHeaders("DELETE", canonicalPath(config.bucket, key), "", {});
  const response = await fetch(`${config.endpoint}${canonicalPath(config.bucket, key)}`, {
    method: "DELETE",
    headers,
  });
  if (!response.ok && response.status !== 404) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Storage delete failed (${response.status}). ${detail.slice(0, 160)}`.trim());
  }
}
