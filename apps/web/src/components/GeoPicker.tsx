import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "../lib/api";
import { useCan, useMe } from "../lib/auth";
import { Button, Field, Input, Select } from "./ui";

export const GEO_LEVELS = ["state", "district", "tehsil", "village"] as const;
export type GeoLevel = (typeof GEO_LEVELS)[number];
export type GeoValue = Partial<Record<`${GeoLevel}_id`, string>>;

function LevelSelect({
  level,
  parentId,
  value,
  onChange,
}: {
  level: GeoLevel;
  parentId?: string;
  value?: string;
  onChange: (id: string) => void;
}) {
  const me = useMe();
  const canManageGeo = useCan()("geography.manage");
  const qc = useQueryClient();
  const needsParent = level !== "state";

  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const units = useQuery({
    queryKey: ["geo-units", level, parentId],
    queryFn: () => api.geo.list({ level, parent_id: parentId }),
    enabled: !needsParent || !!parentId,
  });

  const label = me.terminology[level];
  const prevLevel = GEO_LEVELS[GEO_LEVELS.indexOf(level) - 1];
  const prevLabel = prevLevel ? me.terminology[prevLevel] : "";
  const list = units.data ?? [];
  const isWaitingParent = needsParent && !parentId;
  const isEmptyAfterLoad = !isWaitingParent && !units.isLoading && list.length === 0;

  let placeholder = `Select ${label}`;
  if (isWaitingParent) placeholder = `Select ${prevLabel} first`;
  else if (units.isLoading) placeholder = `Loading ${label.toLowerCase()}…`;
  else if (isEmptyAfterLoad) placeholder = `No ${label.toLowerCase()}s listed`;

  async function handleQuickAdd() {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setSaving(true);
    setAddError(null);
    try {
      const created = await api.geo.create({
        level,
        name: trimmed,
        parent_id: parentId ?? null,
      });
      await qc.invalidateQueries({ queryKey: ["geo-units", level, parentId] });
      onChange(created.id);
      setNewName("");
      setAdding(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : `Could not add ${label.toLowerCase()}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <span className="field-label">{label}</span>
        {canManageGeo && !isWaitingParent && !adding && (
          <button
            type="button"
            className="btn-link small"
            style={{
              background: "none",
              border: "none",
              padding: 0,
              color: "var(--accent)",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 500,
            }}
            onClick={() => {
              setAdding(true);
              setAddError(null);
            }}
          >
            + Add
          </button>
        )}
      </div>
      {adding ? (
        <div className="stack" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 4 }}>
            <Input
              placeholder={`New ${label.toLowerCase()} name`}
              value={newName}
              autoFocus
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleQuickAdd();
                } else if (e.key === "Escape") {
                  setAdding(false);
                }
              }}
            />
            <Button type="button" size="sm" variant="primary" disabled={saving || !newName.trim()} onClick={handleQuickAdd}>
              {saving ? "…" : "Add"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setAdding(false)}>
              ✕
            </Button>
          </div>
          {addError && <span className="error-text small">{addError}</span>}
        </div>
      ) : (
        <Field label="">
          <Select
            aria-label={label}
            value={value ?? ""}
            disabled={isWaitingParent || isEmptyAfterLoad}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            options={list.map((u) => ({ value: u.id, label: u.local_name ? `${u.name} (${u.local_name})` : u.name }))}
          />
        </Field>
      )}
    </div>
  );
}

export function GeoPicker({ value, onChange }: { value: GeoValue; onChange: (v: GeoValue) => void }) {
  return (
    <div className="grid grid-4">
      {GEO_LEVELS.map((level, i) => {
        const parentLevel = i > 0 ? GEO_LEVELS[i - 1] : undefined;
        return (
          <LevelSelect
            key={level}
            level={level}
            parentId={parentLevel ? value[`${parentLevel}_id`] : undefined}
            value={value[`${level}_id`]}
            onChange={(id) => {
              const next: GeoValue = { ...value, [`${level}_id`]: id || undefined };
              for (const lower of GEO_LEVELS.slice(i + 1)) next[`${lower}_id`] = undefined;
              onChange(next);
            }}
          />
        );
      })}
    </div>
  );
}
