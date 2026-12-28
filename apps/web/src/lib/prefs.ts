export interface UserPrefs {
  defaultDealsView: "pipeline" | "list";
  defaultBasemap: "street" | "satellite";
  whatsappTemplate: string;
  moneyFormat: "compact" | "exact";
  highlightOverdue: boolean;
  defaultProjectTab: "projects" | "billing";
  compactDensity: boolean;
  startPage: "/" | "/deals" | "/properties" | "/map" | "/tasks" | "/sales";
  preferredAreaUnit: "acre" | "hectare" | "sqft" | "sqm";
  timeFormat: "12h" | "24h";
  notifyDealSla: boolean;
  notifyTasks: boolean;
  notifyDocuments: boolean;
  notifyPayments: boolean;
}

export const DEFAULT_PREFS: UserPrefs = {
  defaultDealsView: "pipeline",
  defaultBasemap: "street",
  whatsappTemplate: "Hello {name}, reaching out from LandForge CRM regarding your land parcel.",
  moneyFormat: "compact",
  highlightOverdue: true,
  defaultProjectTab: "projects",
  compactDensity: false,
  startPage: "/",
  preferredAreaUnit: "acre",
  timeFormat: "12h",
  notifyDealSla: true,
  notifyTasks: true,
  notifyDocuments: true,
  notifyPayments: true,
};

export function loadUserPrefs(userId?: string | null): UserPrefs {
  if (!userId) return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem(`landcrm.prefs.${userId}`);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<UserPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function applyDensity(compact: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.density = compact ? "compact" : "comfortable";
}

export function saveUserPrefs(userId: string, prefs: UserPrefs): void {
  localStorage.setItem(`landcrm.prefs.${userId}`, JSON.stringify(prefs));
  applyDensity(prefs.compactDensity);
}
