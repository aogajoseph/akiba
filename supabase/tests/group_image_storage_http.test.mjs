import { randomUUID } from "node:crypto";

const apiUrl = process.env.API_URL;
const anonKey = process.env.ANON_KEY;
const serviceRoleKey = process.env.SERVICE_ROLE_KEY;

if (!apiUrl || !anonKey || !serviceRoleKey) {
  throw new Error("API_URL, ANON_KEY and SERVICE_ROLE_KEY are required from supabase status -o env");
}

const userId = randomUUID();
const groupId = randomUUID();
const objectPath = userId + "/" + groupId + ".jpg";
const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
const objectUrl = apiUrl.replace(/\/$/, "") + "/storage/v1/object/group-images/" + encodedPath;
const listUrl = apiUrl.replace(/\/$/, "") + "/storage/v1/object/list/group-images";
const headers = {
  apikey: serviceRoleKey,
  Authorization: "Bearer " + serviceRoleKey,
  "Content-Type": "image/jpeg",
  "x-upsert": "false",
};

// Minimal JPEG-like payload; the test is about Storage authorization, not image decoding.
const imageBytes = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06,
  0x05, 0x08, 0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d,
  0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12, 0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f,
  0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27, 0x20, 0x22, 0x2c,
  0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34,
  0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xd9,
]);

const uploaded = await fetch(objectUrl, { method: "POST", headers, body: imageBytes });
if (!uploaded.ok) {
  throw new Error("Could not create the private test object: " + uploaded.status + " " + await uploaded.text());
}

try {
  const anonymousHeaders = { apikey: anonKey, Authorization: "Bearer " + anonKey };

  const download = await fetch(objectUrl, { headers: anonymousHeaders });
  if (download.ok) {
    throw new Error("Anonymous request retrieved a private group-image object (HTTP 200)");
  }

  // Legacy public URLs must stop serving cached/origin content once the bucket
  // is private; this is the URL shape previously emitted by getPublicUrl().
  const legacyPublicUrl = apiUrl.replace(/\\/$/, "") + "/storage/v1/object/public/group-images/" + encodedPath;
  const legacyPublicDownload = await fetch(legacyPublicUrl);
  if (legacyPublicDownload.ok) {
    throw new Error("Legacy public group-image URL still serves an anonymous download");
  }

  const listing = await fetch(listUrl, {
    method: "POST",
    headers: { ...anonymousHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({
      prefix: userId + "/",
      limit: 100,
      offset: 0,
      sortBy: { column: "name", order: "asc" },
    }),
  });

  if (listing.ok) {
    const rows = await listing.json();
    if (Array.isArray(rows) && rows.some((row) => row.name === groupId + ".jpg")) {
      throw new Error("Anonymous request enumerated a private group-image object");
    }
  }
} finally {
  const removed = await fetch(objectUrl, {
    method: "DELETE",
    headers: { apikey: serviceRoleKey, Authorization: "Bearer " + serviceRoleKey },
  });
  if (!removed.ok) {
    throw new Error("Could not clean up the private test object: " + removed.status);
  }
}

console.log("Anonymous Storage download and listing checks passed.");
