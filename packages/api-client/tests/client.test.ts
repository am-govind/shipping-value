import test from "node:test";
import assert from "node:assert/strict";

import { ApiError, Http, buildQuery } from "../src/http.ts";

test("buildQuery omits nullish/empty values and expands arrays", () => {
  assert.equal(buildQuery(), "");
  assert.equal(
    buildQuery({ q: "land", status: ["open", "done"], empty: "", nil: null, skip: undefined }),
    "?q=land&status=open&status=done",
  );
});

test("Http sends cookie CSRF headers or bearer token, tenant/branch headers, and handles 401/ApiError", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let unauthorizedCount = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} });
    if (String(input).endsWith("/unauth")) {
      return new Response(JSON.stringify({ error: { code: "unauthorized", message: "Expired", details: {} } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const cookieHttp = new Http({
    baseUrl: "https://api.example.test/",
    mode: "cookie",
    getTenantId: () => "t-1",
    getBranchId: () => "b-1",
    onUnauthorized: () => {
      unauthorizedCount += 1;
    },
    fetchImpl: mockFetch,
  });

  const okRes = await cookieHttp.post<{ ok: boolean }>("/api/v1/owners", { full_name: "Test" });
  assert.deepEqual(okRes, { ok: true });
  assert.equal(calls[0].url, "https://api.example.test/api/v1/owners");
  assert.equal(calls[0].init.credentials, "include");
  assert.deepEqual(calls[0].init.headers, {
    Accept: "application/json",
    "Content-Type": "application/json",
    "X-Tenant-Id": "t-1",
    "X-Branch-Id": "b-1",
    "X-Requested-With": "landcrm",
  });

  await assert.rejects(
    () => cookieHttp.get("/api/v1/unauth"),
    (err: unknown) => err instanceof ApiError && err.status === 401 && err.code === "unauthorized" && err.message === "Expired",
  );
  assert.equal(unauthorizedCount, 1);

  const bearerHttp = new Http({
    baseUrl: "https://api.example.test",
    mode: "bearer",
    getAccessToken: async () => "dev:admin@acme.test",
    fetchImpl: mockFetch,
  });
  await bearerHttp.get("/api/v1/me");
  assert.equal(calls[2].init.credentials, "omit");
  assert.equal((calls[2].init.headers as Record<string, string>).Authorization, "Bearer dev:admin@acme.test");
});

test("Http.get passes query parameters and fetchBlob returns Blob", async () => {
  const seenUrls: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.endsWith("/pdf")) {
      return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      });
    }
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const http = new Http({
    baseUrl: "https://api.example.test",
    mode: "cookie",
    fetchImpl: mockFetch,
  });

  await http.get("/api/v1/chat/rooms/room-1/messages", { before_id: "msg-9", limit: 25 });
  assert.equal(seenUrls[0], "https://api.example.test/api/v1/chat/rooms/room-1/messages?before_id=msg-9&limit=25");

  const blob = await http.fetchBlob("/api/v1/sales/demand-notes/dn-1/pdf");
  assert.equal(blob.size, 4);
});
