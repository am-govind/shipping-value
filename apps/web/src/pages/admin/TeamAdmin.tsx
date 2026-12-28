import { humanize } from "@landcrm/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  Badge,
  Button,
  Card,
  DateText,
  Field,
  Input,
  Modal,
  Table,
  TextArea,
  useAction,
  useToast,
} from "../../components/ui";
import { api } from "../../lib/api";
import { useMe } from "../../lib/auth";

function useRoles() {
  const me = useMe();
  return useQuery({ queryKey: ["roles", me.tenant_id], queryFn: api.tenant.roles, enabled: !!me.tenant_id });
}

function RolePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
}) {
  const roles = useRoles();
  const allRoles = roles.data ?? [];

  const groups = [
    {
      title: "Branch Hierarchy (Branch-Scoped)",
      hint: "Requires assigning a specific branch. Enforces strict data isolation.",
      keys: ["broker", "salesperson", "accounts"],
    },
    {
      title: "Company Leadership & Projects",
      hint: "Company-wide administration and project development.",
      keys: ["tenant_admin", "builder"],
    },
  ];

  return (
    <div className="stack" style={{ gap: 16 }}>
      {groups.map((group) => {
        const groupRoles = allRoles.filter((r) => group.keys.includes(r.key));
        if (!groupRoles.length) return null;
        return (
          <div key={group.title} className="stack" style={{ gap: 6 }}>
            <div>
              <strong style={{ fontSize: 13 }}>{group.title}</strong>
              <div className="muted small">{group.hint}</div>
            </div>
            <div className="grid grid-2" style={{ gap: 8 }}>
              {groupRoles.map((r) => {
                const checked = value.includes(r.key);
                return (
                  <label
                    key={r.key}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 10,
                      padding: "8px 12px",
                      borderRadius: 6,
                      border: `1px solid ${checked ? "var(--primary-border)" : "var(--border)"}`,
                      background: checked ? "var(--primary-soft)" : "var(--surface-subtle)",
                      color: "var(--text)",
                      opacity: disabled ? 0.65 : 1,
                      cursor: disabled ? "not-allowed" : "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      style={{ marginTop: 3 }}
                      disabled={disabled}
                      checked={checked}
                      onChange={(e) =>
                        onChange(
                          e.target.checked
                            ? [...value, r.key]
                            : value.filter((k) => k !== r.key),
                        )
                      }
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{r.name}</div>
                      {r.description && (
                        <div className="muted small" style={{ marginTop: 2, lineHeight: 1.35 }}>
                          {r.description}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function MembersAdmin({ onInvite }: { onInvite: () => void }) {
  const me = useMe();
  const readOnly = me.is_system_admin;
  const members = useQuery({ queryKey: ["members", me.tenant_id], queryFn: api.tenant.members, enabled: !!me.tenant_id });
  const branches = useQuery({ queryKey: ["branches", me.tenant_id], queryFn: api.branches.list, enabled: !!me.tenant_id });
  const [editing, setEditing] = useState<{
    id: string;
    userId: string;
    role_keys: string[];
    title: string;
    name: string;
    branch_id: string;
  } | null>(null);
  const toggle = useAction(
    ({ id, is_active }: { id: string; is_active: boolean }) =>
      api.tenant.updateMember(id, { is_active }),
    { invalidate: [["members"], ["tenant-users"], ["organization-chart"]] },
  );
  const remove = useAction(
    (id: string) => api.tenant.deleteMember(id),
    { invalidate: [["members"], ["tenant-users"], ["organization-chart"]], success: "Member deleted" },
  );
  const save = useAction(
    () =>
      api.tenant.updateMember(editing!.id, {
        ...(editing!.userId === me.id ? {} : { role_keys: editing!.role_keys }),
        title: editing!.title || null,
        branch_id: editing!.branch_id || null,
      }),
    {
      invalidate: [["members"]],
      success: "Member updated",
      onSuccess: () => setEditing(null),
    },
  );
  const editingRequiresBranch = editing?.role_keys.some((role) =>
    ["broker", "salesperson", "accounts"].includes(role),
  ) ?? false;
  if (!me.tenant_id) {
    return (
      <Card title="Members">
        <div className="muted">Select a company workspace from the top bar to view its members.</div>
      </Card>
    );
  }
  return (
    <Card
      title="Members"
      actions={
        !readOnly ? (
          <Button variant="primary" onClick={onInvite}>
            Invite member
          </Button>
        ) : undefined
      }
    >
      {readOnly && (
        <div className="muted small" style={{ marginBottom: 12 }}>
          Read-only view for platform administrators. Tenant administrators manage member accounts.
        </div>
      )}
      <Table
        rows={members.data}
        columns={[
          {
            key: "n",
            header: "Name",
            render: (m) => (
              <div>
                {m.user.display_name ?? "—"}
                <div className="muted small">{m.user.email}</div>
              </div>
            ),
          },
          { key: "t", header: "Title", render: (m) => m.title ?? "" },
          {
            key: "r",
            header: "Roles",
            render: (m) => (
              <div className="row">
                {m.role_keys.map((k) => (
                  <Badge key={k}>{humanize(k)}</Badge>
                ))}
              </div>
            ),
          },
          {
            key: "s",
            header: "Status",
            render: (m) =>
              m.is_active ? (
                <Badge tone="success">active</Badge>
              ) : (
                <Badge tone="danger">deactivated</Badge>
              ),
          },
          ...(!readOnly
            ? [
                {
                  key: "x",
                  header: "",
                  render: (m: NonNullable<typeof members.data>[number]) => (
                    <div className="row">
                      <Button
                        size="sm"
                        onClick={() =>
                          setEditing({
                            id: m.membership_id,
                            userId: m.user.id,
                            role_keys: m.role_keys,
                            title: m.title ?? "",
                            name: m.user.display_name ?? m.user.email ?? "",
                            branch_id: m.branch_id ?? "",
                          })
                        }
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant={m.is_active ? "danger" : "default"}
                        onClick={() =>
                          toggle.mutate({
                            id: m.membership_id,
                            is_active: !m.is_active,
                          })
                        }
                      >
                        {m.is_active ? "Deactivate" : "Reactivate"}
                      </Button>
                      {!m.is_active && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={remove.isPending}
                          onClick={() => {
                            const label = m.user.display_name ?? m.user.email ?? "this member";
                            if (window.confirm(`Permanently remove ${label} from this company?`)) {
                              remove.mutate(m.membership_id);
                            }
                          }}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      {editing && (
        <Modal title={`Edit ${editing.name}`} onClose={() => setEditing(null)}>
          <div className="stack">
            <Field label="Title">
              <Input
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
              />
            </Field>
            <Field label="Branch">
              <select
                className="input"
                required={editingRequiresBranch}
                value={editing.branch_id}
                onChange={(e) => setEditing({ ...editing, branch_id: e.target.value })}
              >
                <option value="">Unassigned</option>
                {(branches.data ?? []).map((branch) => (
                  <option value={branch.id} key={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Roles" hint={editing.userId === me.id ? "You cannot modify your own roles or permissions." : undefined}>
              <RolePicker
                disabled={editing.userId === me.id}
                value={editing.role_keys}
                onChange={(role_keys) => setEditing({ ...editing, role_keys })}
              />
            </Field>
            <div className="row">
              <Button
                variant="primary"
                disabled={!editing.role_keys.length || (editingRequiresBranch && !editing.branch_id) || save.isPending}
                onClick={() => save.mutate(undefined)}
              >
                Save
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Card>
  );
}

export function InvitationsAdmin() {
  const me = useMe();
  const readOnly = me.is_system_admin;
  const invitations = useQuery({ queryKey: ["invitations", me.tenant_id], queryFn: api.tenant.invitations, enabled: !!me.tenant_id });
  const emailStatus = useQuery({ queryKey: ["tenant-email-status"], queryFn: api.tenant.emailStatus, enabled: !!me.tenant_id && !readOnly });
  const branches = useQuery({ queryKey: ["branches", me.tenant_id], queryFn: api.branches.list, enabled: !!me.tenant_id && !readOnly });
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [branchId, setBranchId] = useState("");
  const [confirmingInvite, setConfirmingInvite] = useState(false);
  const invite = useAction(
    () => api.tenant.invite(email, roles, branchId || null),
    {
      invalidate: [["invitations"]],
      onSuccess: (result) => {
        toast("success", result.email_queued
          ? "Invitation created and email queued for delivery."
          : "Invitation created. Email is not configured, so no email was sent.");
        setEmail("");
        setRoles([]);
        setBranchId("");
        setConfirmingInvite(false);
      },
    },
  );
  if (!me.tenant_id) {
    return (
      <Card title="Invitations">
        <div className="muted">Select a company workspace from the top bar to view its invitations.</div>
      </Card>
    );
  }
  return (
    <div className="stack">
      {!readOnly ? (
        <Card title="Invite someone">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            setConfirmingInvite(true);
          }}
        >
          {emailStatus.data && !emailStatus.data.configured && (
            <div className="warn" role="status" aria-live="polite">
              Email delivery is not configured. This creates a pending invitation only; no email
              will be sent. The invitee must sign in with this verified email to join.
            </div>
          )}
          <Field label="Email">
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Roles"><RolePicker value={roles} onChange={setRoles} /></Field>
          {roles.some((role) => ["broker", "salesperson", "accounts"].includes(role)) && (
            <Field label="Branch">
              <select
                className="input"
                required
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
              >
                <option value="">Choose a branch</option>
                {(branches.data ?? []).map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="row">
            <Button variant="primary" disabled={!roles.length || invite.isPending}>
              Invite
            </Button>
          </div>
        </form>
      </Card>
      ) : (
        <Card title="Invitations (read-only)">
          <div className="muted small">
            Read-only view for platform administrators. Tenant administrators send and manage team invitations.
          </div>
        </Card>
      )}
      <Card title="Invitations">
        <Table
          rows={invitations.data}
          empty="No invitations."
          columns={[
            { key: "e", header: "Email", render: (i) => i.email },
            {
              key: "r",
              header: "Roles",
              render: (i) => (
                <div>
                  {i.role_keys.map(humanize).join(", ")}
                  {i.branch_id && <div className="muted small">branch assigned</div>}
                </div>
              ),
            },
            { key: "c", header: "Invited", render: (i) => <DateText value={i.created_at} /> },
            {
              key: "a",
              header: "Accepted",
              render: (i) =>
                i.accepted_at ? (
                  <DateText value={i.accepted_at} />
                ) : (
                  <Badge tone="warning">pending</Badge>
                ),
            },
          ]}
        />
      </Card>
      {confirmingInvite && (
        <Modal
          title={emailStatus.data?.configured ? "Send invitation" : "No invitation email will be sent"}
          onClose={() => setConfirmingInvite(false)}
        >
          <div className="stack">
            <p>
              This will create a pending invitation for <strong>{email}</strong>.
              {emailStatus.data?.configured
                ? ` An invitation email will be queued through ${emailStatus.data.provider}.`
                : " Email delivery is not configured, so you’ll need to contact the invitee yourself."}
            </p>
            <p className="muted">They can join after an account with this verified email signs in.</p>
            <div className="row">
              <Button type="button" onClick={() => setConfirmingInvite(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={invite.isPending}
                onClick={() => invite.mutate(undefined)}
              >
                {emailStatus.data?.configured ? "Send invitation" : "Create pending invitation"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function RolesAdmin() {
  const me = useMe();
  const roles = useRoles();
  const permissions = useQuery({ queryKey: ["all-permissions"], queryFn: api.permissions });
  const isRoleLocked = (roleKey: string) =>
    roleKey === "tenant_admin" || (!me.is_system_admin && me.role_keys.includes(roleKey));
  const [editing, setEditing] = useState<{
    id?: string;
    key: string;
    name: string;
    description: string;
    permissions: string[];
    builtin: boolean;
  } | null>(null);
  const editingLocked = !!(editing?.id && isRoleLocked(editing.key));
  const save = useAction(
    () => {
      const body = {
        key: editing!.key,
        name: editing!.name,
        description: editing!.description || null,
        permissions: editing!.permissions,
      };
      return editing!.id ? api.tenant.updateRole(editing!.id, body) : api.tenant.createRole(body);
    },
    { invalidate: [["roles"], ["me"]], success: "Role saved", onSuccess: () => setEditing(null) },
  );
  const groups = new Map<string, string[]>();
  for (const p of permissions.data ?? []) {
    const g = p.split(".")[0]!;
    groups.set(g, [...(groups.get(g) ?? []), p]);
  }
  if (!me.tenant_id) {
    return (
      <Card title="Roles">
        <div className="muted">Select a company workspace from the top bar to view and edit its roles &amp; permissions.</div>
      </Card>
    );
  }
  return (
    <Card
      title="Roles"
      actions={
        <Button
          variant="primary"
          onClick={() =>
            setEditing({
              key: "",
              name: "",
              description: "",
              permissions: [],
              builtin: false,
            })
          }
        >
          New role
        </Button>
      }
    >
      <Table
        rows={roles.data}
        onRowClick={(r) =>
          setEditing({
            id: r.id,
            key: r.key,
            name: r.name,
            description: r.description ?? "",
            permissions: r.permissions,
            builtin: r.is_builtin,
          })
        }
        columns={[
          {
            key: "n",
            header: "Role",
            render: (r) => (
              <div>
                {r.name} {r.is_builtin && <Badge>built-in</Badge>} {isRoleLocked(r.key) && <Badge tone="info">locked</Badge>}
                <div className="muted small">{r.description}</div>
              </div>
            ),
          },
          { key: "k", header: "Key", render: (r) => <span className="mono small">{r.key}</span> },
          { key: "p", header: "Permissions", render: (r) => r.permissions.length },
        ]}
      />
      {editing && (
        <Modal
          title={editing.id ? (editingLocked ? `View ${editing.name} (Locked)` : `Edit ${editing.name}`) : "New role"}
          onClose={() => setEditing(null)}
          wide
        >
          <div className="stack">
            {editingLocked && (
              <div className="warn">
                The Tenant administrator role and your own assigned role permissions are locked and cannot be edited.
              </div>
            )}
            <div className="grid grid-2">
              <Field label="Key">
                <Input
                  disabled={!!editing.id}
                  value={editing.key}
                  onChange={(e) => setEditing({ ...editing, key: e.target.value })}
                  placeholder="e.g. field_agent"
                />
              </Field>
              <Field label="Name">
                <Input
                  disabled={editingLocked}
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Description">
              <TextArea
                disabled={editingLocked}
                value={editing.description}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
              />
            </Field>
            <div className="grid grid-3">
              {[...groups.entries()].map(([g, perms]) => (
                <Card key={g} title={humanize(g)}>
                  {perms.map((p) => (
                    <label key={p} className="row small" style={{ opacity: editingLocked ? 0.75 : 1 }}>
                      <input
                        type="checkbox"
                        disabled={editingLocked}
                        checked={editing.permissions.includes(p)}
                        onChange={(e) => {
                          if (editingLocked) return;
                          setEditing({
                            ...editing,
                            permissions: e.target.checked
                              ? [...editing.permissions, p]
                              : editing.permissions.filter((x) => x !== p),
                          });
                        }}
                      />
                      <span className="mono">{p}</span>
                    </label>
                  ))}
                </Card>
              ))}
            </div>
            <div className="row">
              {editingLocked ? (
                <Button onClick={() => setEditing(null)}>Close</Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={!editing.key || !editing.name || save.isPending}
                  onClick={() => save.mutate(undefined)}
                >
                  Save
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </Card>
  );
}
