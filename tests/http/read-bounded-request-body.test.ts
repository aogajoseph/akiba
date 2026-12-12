import { describe, expect, it } from "vitest";
import { readBoundedRequestBody } from "../../lib/http/read-bounded-request-body";

describe("readBoundedRequestBody", () => {
  it("reads a body within the configured byte limit", async () => {
    const request = new Request("https://example.test", {
      method: "POST",
      body: JSON.stringify({ value: "safe" }),
    });
    await expect(readBoundedRequestBody(request, 100)).resolves.toEqual({
      ok: true,
      text: JSON.stringify({ value: "safe" }),
    });
  });

  it("rejects a body using Content-Length before reading it", async () => {
    const request = new Request("https://example.test", {
      method: "POST",
      headers: { "Content-Length": "1000" },
      body: "x",
    });
    await expect(readBoundedRequestBody(request, 10)).resolves.toEqual({
      ok: false,
      reason: "too_large",
    });
  });

  it("rejects an oversized chunked body without relying on Content-Length", async () => {
    const request = new Request("https://example.test", {
      method: "POST",
      body: "this body is too large",
    });
    await expect(readBoundedRequestBody(request, 5)).resolves.toEqual({
      ok: false,
      reason: "too_large",
    });
  });
});
