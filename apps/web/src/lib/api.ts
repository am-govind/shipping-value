import { createApiClient } from "@landcrm/api-client";

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000";
export const MAP_STYLE_URL =
  (import.meta.env.VITE_MAP_STYLE_URL as string | undefined) ?? "https://demotiles.maplibre.org/style.json";

let accessTokenGetter: (() => Promise<string | null>) | undefined;

export function setAccessTokenGetter(getter: (() => Promise<string | null>) | undefined) {
  accessTokenGetter = getter;
}

export async function getAccessToken(): Promise<string | null> {
  return accessTokenGetter?.() ?? null;
}

export async function openAuthenticatedFile(url: string, filename?: string) {
  const token = await getAccessToken();
  if (!token) throw new Error("Sign in is required to download this file");
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  const blobUrl = URL.createObjectURL(await response.blob());
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  if (filename) anchor.download = filename;
  else anchor.target = "_blank";
  anchor.rel = "noreferrer";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

const TENANT_KEY = "landcrm.tenant";
const BRANCH_KEY = "landcrm.branch";

export function getTenantId(): string | null {
  return localStorage.getItem(TENANT_KEY);
}

export function setTenantId(id: string | null) {
  if (id) localStorage.setItem(TENANT_KEY, id);
  else localStorage.removeItem(TENANT_KEY);
}

export function getBranchId(): string | null {
  return localStorage.getItem(BRANCH_KEY);
}

export function setBranchId(id: string | null) {
  if (id) localStorage.setItem(BRANCH_KEY, id);
  else localStorage.removeItem(BRANCH_KEY);
}

export const api = createApiClient({
  baseUrl: API_BASE_URL,
  mode: "bearer",
  getAccessToken,
  getTenantId,
  getBranchId,
});
