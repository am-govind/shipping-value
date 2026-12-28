# LandForge UI and UX Improvement Roadmap

## Purpose

This roadmap combines interface design, workflow usability, and product reliability into one improvement program. It is based on a code and product-document review of the React web app, shared UI, permissions, mobile foundation, and the product plan, plus the sign-in, workspace, tenant setup, and membership-editing problems reported during staging use.

This is a repository review, not a usability study. The observations below describe the current implementation and reported failures; the proposed priorities should be validated with a few real users from each role before large visual changes begin.

## Product experience to optimize

LandForge is a land acquisition and project-sales workspace. A user should be able to follow the full chain without losing context:

```text
Tenant and branch
  → Owner and parcel
  → Acquisition deal and due diligence
  → Documents, map, visits, tasks, payments, and approvals
  → Closed acquisition
  → Project, units, leads, reservations, and billing
```

The parcel is the center of the product. The interface should make it easy to answer four questions at any point:

1. Which company and branch am I working in?
2. What is the current state of this owner, parcel, deal, or unit?
3. What is the next action, who owns it, and when is it due?
4. What evidence or approval is needed before the state can change?

## Current-state findings

### What the code and product plan already do well

- The domain model distinguishes owners, properties, and acquisition attempts. It preserves historical deals and ownership relationships.
- Important decisions have explicit states: workflow transitions, document review, geometry approval, inventory approval, receipt review, and reservation approval.
- The deal control center brings stage, due diligence, documents, assignment, and next action together.
- Web and mobile share typed API/domain layers while retaining separate platform surfaces.
- The API resolves tenant, roles, and permissions. The UI uses permissions to guide presentation, and the written architecture correctly says the API remains authoritative.
- The inventory flow includes a duplicate check and asks the user to confirm a new record instead of silently merging it.

### Friction and risks visible in the current implementation

- **Workspace context is easy to misunderstand.** System admins land in a platform workspace, while CRM pages require a tenant. The empty platform state and “choose a workspace” state need to explain the difference between platform administration, a tenant membership, and a selected working company.
- **Authentication and product access are conflated in user expectations.** A successful identity-provider login does not necessarily mean that the person belongs to a tenant or has a role there. The experience should make the sign-in, membership, invitation, and workspace-selection steps distinct and explain the next step when access is missing.
- **The global navigation carries many destinations at once.** Dashboard, deals, properties, owners, map, inventory, sales, visits, tasks, notifications, and administration compete for space. Role-based access helps, but does not by itself create a clear order of work.
- **Some complex tasks are modal-heavy.** The membership editor and sales/inventory flows contain substantial forms. When validation or API failures occur, a toast alone is not enough to identify the field, explain why it failed, and preserve the user's work.
- **Membership role rules are not self-explanatory.** Role selection, branch requirements, titles, active state, and tenant membership are separate concepts. The interface needs to expose which choices are valid and why; errors such as failed fetch/422 should resolve to actionable field or permission messages.
- **Some workflows rely on browser-native prompts.** For example, deal backward moves/skips and owner verification use `window.prompt`. These break the visual flow, provide weak context, and make reason capture harder to review.
- **Dense pages expose implementation-oriented detail.** Inventory search has many filters at once; property and deal screens show useful facts, but the strongest next action and blockers should be easier to scan.
- **State feedback needs a consistent model.** Loading, no results, no permission, failed request, pending approval, and successful completion should be distinct states with recovery actions. Empty states should tell a user what to do, not just that data is absent.
- **The mobile app is still a small foundation.** Its current scope should be confirmed before promising field-work parity. Offline editing, conflict resolution, and queued photo synchronization are outside this UX roadmap until a separate technical discovery establishes the required architecture and effort.
- **The current web sign-in and deployment setup is in transition.** UX copy should be identity-provider neutral so changing from Auth0 to Zitadel does not require redesigning the product flow. Hosting changes do not alter the need for clear session, tenant, and permission states.

## UX principles

1. **Parcel-first navigation.** Owners, deals, documents, visits, maps, and tasks should connect back to a property record and its history.
2. **Show context continuously.** Keep the active tenant and branch visible; distinguish the platform workspace from a tenant workspace in labels and navigation.
3. **Lead with work, then detail.** Put assigned work, overdue actions, blockers, and approvals ahead of summary metrics that do not guide action.
4. **Make state and next step explicit.** Each important record should show status, owner, due date/SLA, next action, and what is preventing progress.
5. **Keep changes explainable and reversible where possible.** Confirm consequential actions, show the effect, capture required reasons, and link to audit history.
6. **Use progressive disclosure.** Start with the fields needed for the current decision; expose advanced filters and configuration when the user asks for them.
7. **Respect role differences without fragmenting the product.** Acquisition, legal, technical, finance, sales, tenant admins, and platform admins have different work queues, but share consistent patterns and terminology.
8. **Design failure and recovery as part of the flow.** Preserve entered form data, show field-level/API errors, provide retry or recovery actions, and avoid generic “failed to fetch” messages.
9. **Treat accessibility and responsive layout as requirements.** Keyboard support, focus management, readable contrast, touch targets, and usable narrow-screen layouts are part of the base design. Native mobile feature expansion is separately scoped.
10. **Never make the frontend the security boundary.** UI permissions can hide or disable actions; FastAPI must enforce permissions, tenant scope, validation, and audit on every mutation.

## Proposed target experience

### 1. A clearer application shell

- Use a compact primary navigation organized around work: **Work**, **Properties**, **Deals**, **Documents/Map**, **Inventory**, **Sales**, and **Administration**. Group lower-frequency destinations rather than putting every route at the same level.
- Keep tenant and branch selectors visible, named, and easy to change. Show a persistent “Platform workspace” label when a system admin is not inside a tenant.
- Make tenant selection a deliberate transition: selecting a tenant opens its CRM and visibly updates context. Provide a direct route back to platform administration.
- Keep account, notifications, and help in predictable locations. Provide a clear sign-out/session-expired experience.
- On smaller screens, use a responsive menu and card/list views instead of relying on horizontal navigation and wide tables.

### 2. Role-aware “Work” home

Replace a one-size dashboard with a role-aware work queue, still allowing users to reach all permitted records:

- **Acquisition:** assigned deals, next visit, missing evidence, and deals over SLA.
- **Legal/technical review:** pending document or geometry reviews, with source record and decision history.
- **Finance/accounts:** payment milestones, receipts needing review, and due dates.
- **Sales:** assigned units, leads needing follow-up, expiring holds, and booking blockers.
- **Tenant admin:** invitations, membership/branch setup, pending configuration, and approval work.
- **System admin:** platform-level tenants and administrators, plus an explicit tenant switch into operational CRM.

Use user permissions and assignment data to tailor the first view, not to imply that inaccessible data exists. Keep understandable empty states for new tenants and newly invited users.

### 3. A consistent record page pattern

For Owner, Property, Deal, Site/Unit, Lead, and Reservation pages, use a shared structure:

- Identity header: human-readable name/code, status, tenant/branch context, owner/assignee, and primary action.
- “At a glance”: next action, due date/SLA, blockers, and relevant summary facts.
- Related records: connected owners, properties, deals, documents, visits, tasks, map/geometry, and payments.
- Activity/history: important changes and approvals with actor, timestamp, reason, and evidence.
- Secondary detail in tabs or collapsible sections, preserving existing domain distinctions.

This pattern should make a property the natural place to understand its owners and historical acquisition attempts without collapsing them into one record.

### 4. A predictable interaction and feedback system

- Standardize page headers, filters, tables, badges, forms, dialogs, confirmation patterns, loading skeletons, empty states, and inline errors in `packages/ui` or the existing shared web UI layer.
- Replace native prompts with focused dialogs that explain the consequence, request a reason when required, validate it inline, and show the action in progress.
- In forms, identify required fields and constraints before submit. Map server validation errors to fields and retain the form values after failure.
- For long operations (uploads, map processing, exports, invitations), show progress and a durable status that remains available after navigation.
- For consequential transitions, show a success state and the resulting status/next action. Keep API request IDs available in support details without exposing them as user-facing jargon.

## Phased delivery plan

### Phase 0 — Validate the highest-cost journeys and instrument the baseline

**Work**

- Walk through the following journeys with the current app and real role accounts: first sign-in/access, create tenant and invite first admin, switch into a tenant, edit a membership role/branch, create property and deal, progress a deal, review a document/geometry, submit and approve inventory, and follow a lead through a reservation.
- Recruit 1–2 people for each common persona: acquisition, reviewer, finance, sales, tenant admin, and platform admin. Observe where they pause or misunderstand; do not lead them through the steps.
- Record task completion, time, abandonment, API error rate, and support incidents for a small number of important actions. Add client-side error boundaries and structured non-sensitive UX telemetry only where existing observability does not cover the experience. Do not log access tokens, session cookies, document content, or unnecessary personal data.
- Agree on product terms: tenant/company/organisation, branch, member, invitation, role, title, platform admin, and tenant admin.

**Exit criteria**

- A baseline and top five observed friction points are documented.
- Teams agree on the user-facing names and the difference between authentication, membership, and authorization.
- Each priority journey has a named owner and a clear success condition.

### Phase 1 — Fix the shared shell and access journey

**Work**

- Make the platform workspace and tenant workspace visibly different.
- Clarify sign-in success versus “no tenant membership,” inactive membership, expired session, and insufficient permission. Give each state a relevant next action (choose a company, request/invite access, contact admin, or sign in again).
- Rework tenant switching and retain the selected tenant only when the user is still authorized for it. Clear tenant-scoped query/cache data on switch or logout.
- Simplify primary navigation and ensure routes remain reachable for users with appropriate permissions.
- Make provider-specific settings invisible to ordinary product users. Keep customer-facing copy provider-neutral for the planned Zitadel move.

**Exit criteria**

- A newly invited user can tell whether sign-in succeeded and why they cannot yet enter a company.
- A system admin can tell whether they are in platform administration or a tenant CRM and can deliberately enter/leave a tenant.
- There are no loops between login, `/me`, workspace selection, and a generic 401 screen.

### Phase 2 — Reliable tenant setup and membership management

**Work**

- Turn tenant creation into a guided setup path: company identity, initial branch (if required), first administrator, invite status, and a checklist of remaining configuration.
- Make invitations a first-class lifecycle: invited, accepted, expired/revoked, and active membership; show whether the person has signed in and what they still need to do.
- Separate **role** (permission set), **title** (display/job title), **branch** (scope/assignment), and **membership status** in the member editor.
- Show role requirements beside the relevant control. If a role requires a branch, identify the missing branch and prevent submission with an inline explanation. Clarify whether multiple roles are supported and what effective access they grant.
- For editing, send a minimal, typed patch and clearly state whether the action changes roles, branch, title, or status. Use a confirmation for privilege escalation or removal of admin access. Keep the API as the final permission and tenant-boundary check.
- Replace generic errors with a mapped response: field validation, stale membership, permission denial, conflict, or temporary network error. Add retry without losing edits where safe.

**Exit criteria**

- A tenant admin can invite a user and later change role/branch/title without deactivating the membership.
- The UI explains invalid role/branch combinations before the API call, while still handling server rejections safely.
- A platform admin can grant/remove tenant-admin access with a clear impact and audit trail.

### Phase 3 — Put daily acquisition work around the property and deal

**Work**

- Create a role-aware Work home with assigned, overdue, blocked, and review queues.
- Improve property search and creation around parcel identifiers and location; make duplicate/possible-match outcomes clear and easy to resolve.
- Make property details the hub for ownership, location/map, document completeness, assignments, visits, and historical/current deals.
- Make deal pipeline cards and deal details answer: current stage, stage age/SLA, assignee, next action, missing checklist evidence, and permitted next transition.
- Replace drag-only or prompt-based transitions with explicit actions that work by keyboard and touch. Show required reason and approval rules before the state change.
- Improve document completeness from a percentage into a list of missing/rejected/expired items with upload, replace, or review actions.

**Exit criteria**

- A user can find a parcel, understand its current acquisition state, and start or resume the right deal without confusing a property with a deal.
- A user can identify the next action and blocker from the queue and the record page.
- Workflow movement records reason, actor, previous/next state, and timestamp and presents that history intelligibly.

### Phase 4 — Make review, map, inventory, and approval work legible

**Work**

- Create review queues for documents, geometry, inventory changes, receipts, and reservations. Each item should include source record, submitted-by, time waiting, risk/priority, and decision options.
- Show a side-by-side comparison for proposed edits where the model preserves revisions; do not silently replace approved information.
- Improve map upload and geometry review with a clear lifecycle: original file, derived draft, validation issues, reviewer decision, active approved geometry, and prior versions.
- For site inventory, keep the existing duplicate check but explain match evidence and make “open existing record” or “confirm new record” clear.
- Show downstream impact before approval/rejection (for example, whether a pending site becomes searchable or whether a revised geometry replaces the active version).

**Exit criteria**

- Reviewers can process a queue without opening unrelated pages to discover the record context.
- Users can distinguish a draft/pending revision from approved/current data.
- Every decision has a visible outcome and an auditable record.

### Phase 5 — Smooth project sales and validate current field flows

**Work**

- Guide closed-won acquisition conversion into a project with clear prerequisites and a summary of what carries forward.
- Separate project, unit inventory, lead, broker/channel partner, reservation, milestone, and receipt concepts in navigation and labels while showing their links.
- Make reservation expiry, approval, and release visible; prevent users from mistaking a temporary hold for a completed booking.
- Improve the supported web field flows for visit scheduling, check-in/out, notes, photo uploads, and follow-up tasks. Make location permission prompts clear and show upload progress and failures.
- Inspect and document which field journeys the current Expo app actually supports. Improve only those existing flows; do not assume feature parity with the web app.
- Defer offline editing, queued mutations, conflict resolution, and background photo synchronization to a separate mobile architecture project. That work needs a data ownership and conflict policy, upload queue design, retry/idempotency rules, and explicit handling for geometry and large media before it is estimated or promised.

**Exit criteria**

- Sales users can see which unit/lead action is theirs and whether a hold or booking is confirmed.
- Users can complete the supported field visit flow and understand upload or location failures.
- The current mobile app's supported journeys and gaps are documented; no offline capability is implied.
- Project data remains traceable to the acquisition deal and original evidence.

### Phase 6 — Accessibility, responsive fit, and continuous improvement

**Work**

- Test common tasks with keyboard only, screen reader, browser zoom, mobile viewport, and touch input.
- Improve table alternatives for narrow screens (cards or focused record summaries), filter reset/active-filter display, pagination, and empty/loading/error states.
- Review color contrast, semantic headings/labels, focus trapping/restoration in dialogs, and status text that does not depend on color alone.
- Repeat the baseline journeys and prioritize the next set of fixes from observed user impact.

**Exit criteria**

- Core journeys can be completed on supported desktop and mobile viewports and with keyboard navigation.
- The team can compare completion, time, and error rates against Phase 0.

## Prioritization

Use this order when capacity is limited:

1. **Access and workspace comprehension** — users cannot work until they understand why they are signed in and what workspace they can enter.
2. **Membership edits and onboarding reliability** — current reported failures block tenant operations and create support load.
3. **Work queue and parcel/deal next actions** — this is the product’s daily value and matches the parcel-centered model.
4. **Review and approval queues** — these protect legal, financial, geographic, and inventory data quality.
5. **Sales and field polish** — improves end-to-end continuity and mobile adoption.
6. **Broad visual refresh** — apply the design system as journeys become clear; avoid a cosmetic redesign that preserves confusing behavior.

## Measures of success

Capture baselines in Phase 0, then review monthly or after each significant release:

- Sign-in-to-workspace completion rate and time; number of “no membership” support cases.
- Tenant setup completion rate; invitation acceptance and time to first successful tenant action.
- Membership edit success rate, 4xx/5xx rate, and number of retries/support cases.
- Time to find a property and time from deal creation to first meaningful action.
- Percentage of open deals with an assigned next action and due date; overdue/stuck deal count and time to resolution.
- Document/review queue waiting time and approval/rejection rework rate.
- Inventory duplicate rate and pending-change turnaround time.
- Supported field visit completion and photo-upload failure/recovery rate.
- Usability task completion by role, with short qualitative notes on confusion points.

Do not optimize only for clicks or screen time. For land, legal, and financial processes, a slower but deliberate and auditable decision can be the correct experience.

## Technical and product guardrails

- Keep business rules, tenant scope, authorization, validation, and audit in FastAPI services. Frontend checks improve usability but never grant access.
- Keep shared API/domain types synchronized. For a feature that changes API behavior, follow SQLAlchemy → Pydantic → service/router → API client → domain type → web/mobile.
- Preserve immutable originals, version history, historical ownership/deal facts, approval boundaries, and existing audit semantics.
- Do not promise functionality outside the current product scope (OCR, e-signature, broker self-service, external payments, or full workflow authoring) as part of a UI refresh.
- Keep OIDC provider-neutral. A same-origin web/API deployment can simplify browser cookie behavior, but it does not replace CSRF protection, secure cookie settings, backend authorization, or tenant scoping.
- Treat Vite/toolchain maintenance and deployment cleanup as a separate engineering track. It supports reliable delivery but is not itself a UX strategy.
- Do not include offline mobile sync in this roadmap. Revisit it after mobile scope and data-conflict behavior have a dedicated technical design and estimate.
- Avoid broad redesigns of every page before the highest-impact journeys are validated; use shared patterns to improve pages incrementally.

## Recommended first release slice

Start with **workspace/access clarity + membership editing reliability** as one coherent slice:

1. Define clear states for signed out, signed in with no tenant, inactive membership, tenant selected, and platform workspace.
2. Label platform and tenant contexts in the shell and make switching explicit.
3. Redesign the member editor around separate role, branch, title, and active-state fields with inline requirements and server errors.
4. Preserve changes on network/validation failure and show a useful outcome on success.
5. Validate the flow with a system admin and tenant admin before expanding the new interaction pattern elsewhere.

This slice directly addresses the observed operational friction and establishes the shell, form, error, and permission patterns needed for the broader roadmap.
