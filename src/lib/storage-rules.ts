// The rules for what may be stored under a church's folder, and what a key means.
//
// Two things have to be true of every stored file, and both are decided here so
// no caller can decide them differently:
//
//   * a key proves nothing. A path is a label, not permission, so every read is
//     checked against the church that is asking before anything is signed;
//   * a church's files live under its own id, in one of a short list of folders.
//     A free-form prefix drifts into `photos/`, `misc/`, `new folder/`, and then
//     nobody can tell which tenant a file belongs to.
//
// Kept free of storage calls so the rules can be tested without a bucket.

/** The only folders a church's files live in. */
export const CHURCH_STORAGE_CATEGORIES = [
  "members",
  "certificates",
  "events",
  "ministries",
  "financial-documents",
  "general-documents",
] as const;

export type ChurchStorageCategory = (typeof CHURCH_STORAGE_CATEGORIES)[number];

/** Images are small; a scanned certificate or a receipt is not. */
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const DOCUMENT_TYPES = ["application/pdf", ...IMAGE_TYPES];
const SHEET_TYPES = ["text/csv", "application/pdf", ...IMAGE_TYPES];

/** Which content types a folder accepts. */
function allowedTypes(category: ChurchStorageCategory): string[] {
  if (category === "members" || category === "events" || category === "ministries") return IMAGE_TYPES;
  if (category === "financial-documents") return SHEET_TYPES;
  return DOCUMENT_TYPES;
}

function maxBytes(category: ChurchStorageCategory): number {
  return category === "members" || category === "events" || category === "ministries"
    ? IMAGE_MAX_BYTES
    : DOCUMENT_MAX_BYTES;
}

/** The extension to keep, cleaned so a name cannot smuggle a path or a script. */
function safeExtension(fileName: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(fileName.trim());
  return match?.[1] ? match[1].toLowerCase() : "bin";
}

/**
 * The key a new file gets.
 *
 * The church id, then the folder, then a random name - so two people uploading
 * `photo.jpg` never collide, and the key cannot be guessed from a name somebody
 * already knows.
 */
export function churchObjectKey(params: {
  churchId: string;
  category: ChurchStorageCategory;
  fileName: string;
  now?: Date;
  id?: string;
}): string {
  const stamp = (params.now ?? new Date()).getTime();
  const id = params.id ?? crypto.randomUUID();
  const extension = safeExtension(params.fileName);
  return `churches/${params.churchId}/${params.category}/${stamp}-${id}.${extension}`;
}

/** Whether a key is inside one church's folder. The one place this is decided. */
export function isChurchStoragePath(key: string, churchId: string): boolean {
  if (!churchId) return false;
  const clean = key.trim().replace(/^\/+/, "");
  if (!clean || clean.includes("..")) return false;
  return clean.startsWith(`churches/${churchId}/`);
}

/**
 * Why a key may not be opened, or null when it may.
 *
 * Returned as a sentence rather than a boolean because the caller has to tell a
 * person what happened, and "not allowed" leaves them guessing.
 */
export function storagePathProblem(key: string, churchId: string): string | null {
  const clean = (key ?? "").trim().replace(/^\/+/, "");
  if (!clean) return "Name the file to open.";
  if (clean.includes("..")) return "That file path is not allowed.";
  if (!isChurchStoragePath(clean, churchId)) return "That file belongs to another church.";
  return null;
}

/**
 * Why a file may not be stored, or null when it may.
 *
 * Size is checked before type: a 40 MB upload is refused on its size whatever it
 * claims to be, which is also the cheapest check to make.
 */
export function uploadProblem(input: {
  category: ChurchStorageCategory;
  contentType: string;
  byteLength: number;
}): string | null {
  if (input.byteLength <= 0) return "The file is empty.";
  const limit = maxBytes(input.category);
  if (input.byteLength > limit) {
    return `That file is ${(input.byteLength / 1024 / 1024).toFixed(1)} MB. The limit here is ${Math.round(limit / 1024 / 1024)} MB.`;
  }
  const type = (input.contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!allowedTypes(input.category).includes(type)) {
    const names = allowedTypes(input.category)
      .map((value) => value.replace("application/pdf", "PDF").replace("image/", "").replace("text/csv", "CSV"))
      .join(", ");
    return `That kind of file is not accepted here. Accepted: ${names}.`;
  }
  return null;
}
