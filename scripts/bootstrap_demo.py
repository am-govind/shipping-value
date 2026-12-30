"""Create the local Land CRM administrator, demo tenant, and sample records."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from io import BytesIO

import app.models  # noqa: F401
from sqlalchemy import select

from app.core.context import RequestContext
from app.core.db import SessionLocal, utcnow
from app.core.features import DEFAULT_FEATURES
from app.core.sequences import TenantSequence
from app.modules.chat.models import ChatMessage, ChatRoom, ChatRoomMember
from app.modules.deals.models import Deal, DealAssignment, DealChecklistItem, DealOwnershipSnapshot, DealStage, DealStageTransition, DueDiligenceItem
from app.modules.deals import service as deal_service
from app.modules.deals.schemas import DealCreate
from app.modules.documents import service as document_service
from app.modules.documents.catalog import ensure_system_classes
from app.modules.documents.models import Document, DocumentClass, RequiredDocumentRule
from app.modules.branches.models import Branch, SalespersonInventoryAssignment
from app.modules.geography.models import GeoUnit
from app.modules.identity.models import MembershipRole, Role, Tenant, TenantMembership, User
from app.modules.identity.service import create_tenant, reconcile_default_roles, seed_default_roles
from app.modules.audit import service as audit_service
from app.modules.inventory import service as inventory_service
from app.modules.inventory.models import SiteRecord, SiteRecordRevision
from app.modules.maps import service as maps_service
from app.modules.maps.models import GeometryVersion, NearbyFeature
from app.modules.notifications.models import Notification
from app.modules.owners.models import Owner, OwnerContact
from app.modules.payments.models import Payment, PaymentMilestone as DealPaymentMilestone
from app.modules.properties.models import Property, PropertyOwner
from app.modules.sales.models import (
    Booking, Broker, BrokerCommission, BuyerPaymentReceipt, DemandNote, InventoryReservation, Lead, PaymentMilestone as SalesMilestone,
    Project, SalesUnit,
)
from app.modules.scoring import service as scoring_service
from app.modules.scoring.models import DealScore, ScoringModel
from app.modules.site_visits.models import SiteVisit, SiteVisitAttendee, SiteVisitNote
from app.modules.tasks.models import Task
from app.modules.workflows.models import (
    ChecklistItemDefinition, StageDefinition, TenantWorkflowActivation, WorkflowTemplate, WorkflowTemplateVersion,
)
from app.modules.workflows.service import ensure_default_template

ADMIN_EMAIL = "developer@example.com"
ISSUER = "urn:landcrm:dev"
TENANT_SLUG = "demo-land"


def _ensure_deal_stages(session, deal, template_version, admin, *, completed=False):
    if session.scalar(select(DealStage.id).where(DealStage.deal_id == deal.id)):
        return
    now = utcnow()
    active_index = len(template_version.stages) - 1 if completed else min(1, len(template_version.stages) - 1)
    deal.current_stage_id = template_version.stages[active_index].id
    deal.stage_entered_at = now
    for index, definition in enumerate(template_version.stages):
        status = "completed" if completed or index < active_index else "active" if index == active_index else "pending"
        stage = DealStage(
            deal_id=deal.id, stage_definition_id=definition.id, position=definition.position, status=status,
            entered_at=now if index == active_index else None, completed_at=now if status == "completed" else None,
        )
        session.add(stage)
        session.flush()
        for item in definition.checklist:
            session.add(
                DealChecklistItem(
                    deal_id=deal.id, deal_stage_id=stage.id, item_definition_id=item.id, position=item.position,
                    is_required=item.is_required, is_hidden=False,
                    status="done" if completed or index < active_index else "pending",
                    completed_by_id=admin.id if completed or index < active_index else None,
                    completed_at=now if completed or index < active_index else None,
                )
            )
    transition_count = len(template_version.stages) if completed else active_index + 1
    for index in range(transition_count):
        definition = template_version.stages[index]
        session.add(
            DealStageTransition(
                deal_id=deal.id,
                from_stage_id=template_version.stages[index - 1].id if index else None,
                to_stage_id=definition.id,
                direction="start" if index == 0 else "forward",
                actor_id=admin.id,
                occurred_at=(deal.closed_at or utcnow()) if completed else now,
            )
        )
    session.flush()


def _seed_document(session, ctx, tenant, owner, prop, deal):
    cls = session.scalar(select(DocumentClass).where(DocumentClass.tenant_id.is_(None), DocumentClass.key == "sale_deed"))
    if cls is None:
        raise RuntimeError("The system document classes were not seeded")
    document = session.scalar(
        select(Document).where(Document.tenant_id == tenant.id, Document.title == "Demo sale deed — Kolar Road parcel")
    )
    if document is None:
        document, _ = document_service.create_document(
            session, ctx, cls=cls, title="Demo sale deed — Kolar Road parcel",
            description="Synthetic sample file for exercising document storage and review locally.",
            stream=BytesIO(b"DEMO DOCUMENT ONLY\\nNot a legal instrument. Replace with a real document in your own workspace.\\n"),
            filename="demo-sale-deed.txt", content_type="text/plain", property_id=prop.id, deal_id=deal.id,
            owner_id=owner.id, reference_number="DEMO-DOC-001", issued_on=date.today(),
        )
        document_service.review(session, ctx, document, decision="approved", note="Approved demo document")
    rule = first_or_create(
        session, RequiredDocumentRule, tenant_id=tenant.id, scope="property", class_id=cls.id,
        defaults={"land_types": ["commercial"], "is_active": True},
    )
    return document


def _sync_sequences(session, tenant_id):
    """Keep manually seeded human-readable codes from colliding with future API-created records."""
    sources = {
        "owner": (Owner, "code"),
        "property": (Property, "code"),
        "deal": (Deal, "code"),
        "site": (SiteRecord, "site_code"),
    }
    for name, (model, field_name) in sources.items():
        codes = session.scalars(select(getattr(model, field_name)).where(model.tenant_id == tenant_id)).all()
        highest = max((int(code.rsplit("-", 1)[-1]) for code in codes if code and code.rsplit("-", 1)[-1].isdigit()), default=0)
        sequence = session.get(TenantSequence, (tenant_id, name))
        if sequence is None:
            sequence = TenantSequence(tenant_id=tenant_id, name=name, next_value=highest + 1)
            session.add(sequence)
        else:
            sequence.next_value = max(sequence.next_value, highest + 1)


def first_or_create(session, model, defaults=None, **lookup):
    row = session.scalar(select(model).filter_by(**lookup))
    if row is None:
        values = {**(defaults or {}), **lookup}
        row = model(**values)
        session.add(row)
        session.flush()
    return row


def ensure_persona(session, tenant, role, *, email: str, name: str, title: str, branch_id=None) -> tuple[User, TenantMembership]:
    user = first_or_create(
        session, User,
        defaults={"display_name": name, "is_active": True, "is_system_admin": False, "email_verified": True},
        oidc_issuer=ISSUER, oidc_subject=email,
    )
    user.email = email
    user.display_name = name
    user.is_active = True
    user.is_system_admin = False
    user.email_verified = True
    membership = session.scalar(select(TenantMembership).where(
        TenantMembership.tenant_id == tenant.id, TenantMembership.user_id == user.id,
    ))
    if membership is None:
        membership = TenantMembership(tenant_id=tenant.id, user_id=user.id)
        session.add(membership)
        session.flush()
    membership.title = title
    membership.branch_id = branch_id
    membership.is_active = True
    membership.roles = [MembershipRole(role_id=role.id)]
    return user, membership


def assign_demo_branch(session, ctx, record, branch_id, entity: str) -> None:
    """Reconcile existing demo rows after branch creation without touching user-created rows."""
    if record.branch_id == branch_id:
        return
    previous = record.branch_id
    record.branch_id = branch_id
    audit_service.record(
        session, ctx, f"{entity}.branch_assigned", entity, record.id,
        changes={"branch_id": {"from": str(previous) if previous else None, "to": str(branch_id)}},
    )


def seed_stage_sample_deals(session, ctx, tenant, branch, template_version, activation, admin, salesperson, *, state, district, tehsil, village, salesperson2=None):
    """Seed one active example per nonterminal stage plus a closed-lost example."""
    stage_specs = [(position, "open") for position in range(len(template_version.stages) - 1)]
    stage_specs.append((min(4, len(template_version.stages) - 2), "lost"))

    for index, (stage_position, outcome) in enumerate(stage_specs, start=1):
        owner = first_or_create(
            session, Owner,
            defaults={
                "tenant_id": tenant.id, "owner_type": "individual", "readiness": "considering",
                "verification_status": "verified", "verified_by_id": admin.id, "verified_at": utcnow(),
                "notes": "Synthetic owner for the local acquisition pipeline demo.", "created_by_id": admin.id,
            },
            tenant_id=tenant.id, code=f"OWN-DEMO-{index:03d}", full_name=f"Demo Parcel Owner {index:02d}",
        )
        prop = first_or_create(
            session, Property,
            defaults={
                "tenant_id": tenant.id, "branch_id": branch.id, "created_by_id": admin.id,
                "land_type": ("agricultural", "commercial", "residential")[index % 3],
                "status": "prospect", "state_id": state.id, "district_id": district.id,
                "tehsil_id": tehsil.id, "village_id": village.id,
                "survey_number": f"DEMO-{index:03d}", "khasra_number": f"{100 + index}/1",
                "address": f"Demo acquisition parcel {index:02d}, Kolar, Bhopal, Madhya Pradesh",
                "pincode": "462042", "latitude": Decimal("23.190000") + Decimal(index) * Decimal("0.002"),
                "longitude": Decimal("77.435000") + Decimal(index) * Decimal("0.002"),
                "area_value": Decimal(3 + index), "area_unit": "acre",
                "title_status": ("unknown", "under_review", "clear")[index % 3],
                "notes": "Synthetic demo parcel; not a real property listing.",
            },
            tenant_id=tenant.id, code=f"PROP-DEMO-{index:03d}", name=f"Demo Acquisition Parcel {index:02d}",
        )
        assign_demo_branch(session, ctx, prop, branch.id, "property")
        first_or_create(
            session, PropertyOwner,
            defaults={
                "tenant_id": tenant.id, "share_percent": Decimal("100"), "ownership_type": "sole",
                "verification_status": "verified", "verified_by_id": admin.id, "verified_at": utcnow(),
                "is_current": True, "created_by_id": admin.id,
            },
            property_id=prop.id, owner_id=owner.id,
        )

        title = f"Demo pipeline {index:02d} — {template_version.stages[stage_position].name}"
        deal = session.scalar(select(Deal).where(
            Deal.tenant_id == tenant.id, Deal.property_id == prop.id, Deal.title == title,
        ))
        if deal is None:
            assignees = []
            if index == 1:
                assignees = [salesperson.id]
            elif index % 2 == 0 and salesperson2:
                assignees = [salesperson2.id]
            elif index % 2 == 0:
                assignees = [salesperson.id]
            deal = deal_service.create_deal(
                session, ctx,
                DealCreate(
                    property_id=prop.id, title=title, activation_id=activation.id,
                    priority=("high" if index % 4 == 0 else "medium"), source="Local demo portfolio",
                    currency="INR", asking_price=Decimal(30_000_000 + index * 5_000_000),
                    expected_price=Decimal(25_000_000 + index * 4_000_000),
                    notes="Synthetic deal seeded to demonstrate workflow stage differences.",
                    assignee_ids=assignees,
                ),
            )
            for position in range(1, stage_position + 1):
                deal_service.transition(
                    session, ctx, deal, target_key=template_version.stages[position].key,
                    reason="Synthetic progression for local workflow demonstration.", bypass_checklist=True,
                )
            if outcome == "lost":
                deal_service.close_deal(
                    session, ctx, deal, outcome="lost", reason="Synthetic closed-lost example for local demo.",
                )


def main() -> None:
    with SessionLocal() as session:
        ensure_system_classes(session)
        admin = first_or_create(
            session,
            User,
            defaults={"display_name": "Global Product Administrator", "is_active": True, "is_system_admin": True, "email_verified": True},
            oidc_issuer=ISSUER,
            oidc_subject=ADMIN_EMAIL,
        )
        admin.email = ADMIN_EMAIL
        admin.is_system_admin = True
        admin.email_verified = True
        tenant = session.scalar(select(Tenant).where(Tenant.slug == TENANT_SLUG))
        if tenant is None:
            tenant = create_tenant(
                session,
                None,
                name="Demo Land Company",
                slug=TENANT_SLUG,
                country_code="IN",
                default_currency="INR",
            )
        tenant.settings = dict(tenant.settings or {})
        tenant.settings.setdefault("gst_percent", "5")
        tenant.settings.setdefault("lead_attribution_days", 60)
        tenant.settings.setdefault("demand_due_days", 14)
        ctx = RequestContext(user_id=admin.id, tenant_id=tenant.id, email=ADMIN_EMAIL, is_system_admin=True)
        roles = {
            role.key: role
            for role in session.scalars(select(Role).where(Role.tenant_id == tenant.id))
        }
        if not roles:
            roles = {role.key: role for role in seed_default_roles(session, tenant)}
        else:
            roles.update({role.key: role for role in reconcile_default_roles(session, tenant)})

        demo_branch = first_or_create(
            session, Branch,
            defaults={
                "tenant_id": tenant.id, "name": "Bhopal Branch", "address": "Kolar Road, Bhopal, Madhya Pradesh",
                "phone": "+91 755 400 0000", "email": "bhopal@example.com", "is_active": True,
            },
            tenant_id=tenant.id, code="BPL-CENTRAL",
        )
        demo_branch.is_active = True

        membership = session.scalar(
            select(TenantMembership).where(TenantMembership.tenant_id == tenant.id, TenantMembership.user_id == admin.id)
        )
        if membership is None:
            membership = TenantMembership(tenant_id=tenant.id, user_id=admin.id, title="Product Administrator")
            session.add(membership)
            session.flush()
        tenant_admin = roles.get("tenant_admin")
        if tenant_admin and not any(mr.role_id == tenant_admin.id for mr in membership.roles):
            membership.roles.append(MembershipRole(role_id=tenant_admin.id))

        tenant_admin_user = first_or_create(
            session,
            User,
            defaults={"display_name": "Demo Tenant Administrator", "is_active": True, "is_system_admin": False, "email_verified": True},
            oidc_issuer=ISSUER,
            oidc_subject="tenant-admin@example.com",
        )
        tenant_admin_user.email = "tenant-admin@example.com"
        tenant_admin_user.display_name = "Demo Tenant Administrator"
        tenant_admin_user.is_active = True
        tenant_admin_user.is_system_admin = False
        tenant_admin_user.email_verified = True
        tenant_admin_membership = session.scalar(
            select(TenantMembership).where(
                TenantMembership.tenant_id == tenant.id, TenantMembership.user_id == tenant_admin_user.id
            )
        )
        if tenant_admin_membership is None:
            tenant_admin_membership = TenantMembership(tenant_id=tenant.id, user_id=tenant_admin_user.id, title="Tenant Administrator")
            session.add(tenant_admin_membership)
            session.flush()
        tenant_admin_membership.is_active = True
        tenant_admin_membership.title = "Tenant Administrator"
        if tenant_admin and not any(mr.role_id == tenant_admin.id for mr in tenant_admin_membership.roles):
            tenant_admin_membership.roles.append(MembershipRole(role_id=tenant_admin.id))

        sales_user, _ = ensure_persona(
            session, tenant, roles["salesperson"], email="sales@example.com", name="Demo Salesperson",
            title="Salesperson", branch_id=demo_branch.id,
        )
        sales2_user, _ = ensure_persona(
            session, tenant, roles["salesperson"], email="sales2@example.com", name="Priya Sharma",
            title="Salesperson", branch_id=demo_branch.id,
        )
        broker_user, _ = ensure_persona(
            session, tenant, roles["broker"], email="broker@example.com", name="Demo Branch Broker",
            title="Broker / Branch Manager", branch_id=demo_branch.id,
        )
        accounts_user, _ = ensure_persona(
            session, tenant, roles["accounts"], email="accounts@example.com", name="Demo Accounts User",
            title="Accounts / Finance", branch_id=demo_branch.id,
        )
        builder_user, _ = ensure_persona(
            session, tenant, roles["builder"], email="builder@example.com", name="Demo Builder",
            title="Builder / Construction", branch_id=None,
        )

        template_version = ensure_default_template(session)
        activation = session.scalar(
            select(TenantWorkflowActivation).where(
                TenantWorkflowActivation.tenant_id == tenant.id,
                TenantWorkflowActivation.template_version_id == template_version.id,
            )
        )
        if activation is None:
            activation = TenantWorkflowActivation(
                tenant_id=tenant.id,
                template_version_id=template_version.id,
                is_active=True,
                is_default=True,
                land_types=[],
                config={},
                activated_by_id=admin.id,
            )
            session.add(activation)
            session.flush()
        elif not activation.is_default:
            for previous in session.scalars(
                select(TenantWorkflowActivation).where(
                    TenantWorkflowActivation.tenant_id == tenant.id,
                    TenantWorkflowActivation.is_default.is_(True),
                    TenantWorkflowActivation.id != activation.id,
                )
            ):
                previous.is_default = False
            activation.is_default = True

        state = first_or_create(session, GeoUnit, level="state", name="Madhya Pradesh", code="MP", tenant_id=None, parent_id=None)
        district = first_or_create(session, GeoUnit, level="district", name="Bhopal", code="BHOPAL", tenant_id=None, parent_id=state.id)
        tehsil = first_or_create(session, GeoUnit, level="tehsil", name="Huzur", code="HUZUR", tenant_id=None, parent_id=district.id)
        village = first_or_create(session, GeoUnit, level="village", name="Kolar", code="KOLAR", tenant_id=None, parent_id=tehsil.id)

        owner = first_or_create(
            session,
            Owner,
            defaults={
                "tenant_id": tenant.id,
                "owner_type": "individual",
                "readiness": "ready_to_sell",
                "verification_status": "verified",
                "notes": "Demo owner for local development.",
                "created_by_id": admin.id,
            },
            tenant_id=tenant.id,
            code="OWN-000001",
            full_name="Rajesh Sharma",
        )
        first_or_create(session, OwnerContact, kind="phone", value="+91 98765 43210", label="Primary", is_primary=True, owner_id=owner.id)
        first_or_create(session, OwnerContact, kind="email", value="rajesh@example.com", label="Primary", is_primary=True, owner_id=owner.id)
        co_owner = first_or_create(
            session,
            Owner,
            defaults={
                "tenant_id": tenant.id,
                "owner_type": "individual",
                "readiness": "considering",
                "verification_status": "verified",
                "notes": "Co-owner in the Kolar Road demo parcel.",
                "created_by_id": admin.id,
            },
            tenant_id=tenant.id,
            code="OWN-000002",
            full_name="Anita Sharma",
        )
        first_or_create(session, OwnerContact, kind="phone", value="+91 98765 43211", label="Primary", is_primary=True, owner_id=co_owner.id)

        prop = first_or_create(
            session,
            Property,
            defaults={
                "tenant_id": tenant.id,
                "branch_id": demo_branch.id,
                "created_by_id": admin.id,
                "land_type": "commercial",
                "status": "in_pipeline",
                "state_id": state.id,
                "district_id": district.id,
                "tehsil_id": tehsil.id,
                "village_id": village.id,
                "survey_number": "42/3",
                "khasra_number": "118/2",
                "address": "Kolar Road, Bhopal, Madhya Pradesh",
                "pincode": "462042",
                "latitude": Decimal("23.189500"),
                "longitude": Decimal("77.434200"),
                "area_value": Decimal("50"),
                "area_unit": "acre",
                "area_sqm_derived": Decimal("202342.821"),
                "land_use": "mixed residential and commercial",
                "road_access": "highway_frontage",
                "road_frontage_value": Decimal("180"),
                "road_frontage_unit": "metre",
                "title_status": "under_review",
                "notes": "Demo parcel for testing the acquisition control center.",
            },
            tenant_id=tenant.id,
            code="PROP-000001",
            name="Kolar Road Development Parcel",
        )
        assign_demo_branch(session, ctx, prop, demo_branch.id, "property")
        owner_link = first_or_create(
            session,
            PropertyOwner,
            defaults={
                "tenant_id": tenant.id,
                "share_percent": Decimal("60"),
                "ownership_type": "co_owner",
                "verification_status": "verified",
                "verified_by_id": admin.id,
                "verified_at": utcnow(),
                "is_current": True,
                "created_by_id": admin.id,
            },
            property_id=prop.id,
            owner_id=owner.id,
        )
        co_owner_link = session.scalar(
            select(PropertyOwner).where(PropertyOwner.property_id == prop.id, PropertyOwner.owner_id == co_owner.id)
        )
        if co_owner_link is None:
            owner_link.share_percent = Decimal("60")
            owner_link.ownership_type = "co_owner"
        co_owner_link = first_or_create(
            session,
            PropertyOwner,
            defaults={
                "tenant_id": tenant.id,
                "share_percent": Decimal("40"),
                "ownership_type": "co_owner",
                "verification_status": "verified",
                "verified_by_id": admin.id,
                "verified_at": utcnow(),
                "is_current": True,
                "created_by_id": admin.id,
            },
            property_id=prop.id,
            owner_id=co_owner.id,
        )

        deal = first_or_create(
            session,
            Deal,
            defaults={
                "tenant_id": tenant.id,
                "created_by_id": admin.id,
                "title": "Acquire Kolar Road Parcel",
                "status": "open",
                "is_active": True,
                "priority": "high",
                "source": "Demo lead",
                "template_version_id": template_version.id,
                "activation_id": activation.id,
                "currency": "INR",
                "asking_price": Decimal("120000000"),
                "expected_price": Decimal("105000000"),
                "next_action": "Collect updated survey report",
                "next_action_due": date.today() + timedelta(days=7),
                "next_action_assignee_id": tenant_admin_user.id,
                "notes": "Demo acquisition deal covering the complete land workflow.",
            },
            tenant_id=tenant.id,
            code="DEAL-000001",
            property_id=prop.id,
        )
        assign_demo_branch(session, ctx, deal, demo_branch.id, "deal")
        _ensure_deal_stages(session, deal, template_version, admin)
        if session.scalar(select(DealOwnershipSnapshot.id).where(DealOwnershipSnapshot.deal_id == deal.id)) is None:
            from app.modules.deals.service import snapshot_ownership

            snapshot_ownership(session, ctx, deal, prop, reason="deal_start", note="Demo ownership snapshot")

        first_or_create(
            session,
            DueDiligenceItem,
            defaults={
                "tenant_id": tenant.id, "created_by_id": admin.id, "category": "legal",
                "title": "Review title chain and encumbrances", "status": "in_progress",
                "severity": "medium", "findings": "Sample review in progress; no legal conclusion.",
                "assignee_id": sales_user.id, "due_date": date.today() + timedelta(days=10),
            },
            tenant_id=tenant.id,
            deal_id=deal.id,
            title="Review title chain and encumbrances",
        )
        first_or_create(
            session,
            DueDiligenceItem,
            defaults={
                "tenant_id": tenant.id, "created_by_id": admin.id, "category": "technical",
                "title": "Confirm parcel boundaries", "status": "clear", "findings": "Demo survey dimensions recorded.",
                "assignee_id": sales_user.id, "reviewer_id": admin.id, "reviewed_at": utcnow(),
            },
            tenant_id=tenant.id,
            deal_id=deal.id,
            title="Confirm parcel boundaries",
        )

        document = _seed_document(session, ctx, tenant, owner, prop, deal)

        # A successful historical acquisition powers the project-sales demo.
        won_deal = first_or_create(
            session,
            Deal,
            defaults={
                "tenant_id": tenant.id, "created_by_id": admin.id, "title": "Acquire Kolar Road Parcel — completed",
                "status": "won", "is_active": False, "priority": "medium", "source": "Demo closed deal",
                "template_version_id": template_version.id, "activation_id": activation.id,
                "currency": "INR", "asking_price": Decimal("120000000"),
                "expected_price": Decimal("105000000"), "negotiated_price": Decimal("102000000"),
                "started_at": utcnow() - timedelta(days=180), "closed_at": utcnow() - timedelta(days=90),
                "next_action": None, "next_action_due": None, "notes": "Synthetic closed-won deal for the sales demo.",
            },
            tenant_id=tenant.id,
            code="DEAL-000002",
            property_id=prop.id,
        )
        assign_demo_branch(session, ctx, won_deal, demo_branch.id, "deal")
        won_deal.status = "won"
        won_deal.is_active = False
        won_deal.closed_at = won_deal.closed_at or utcnow() - timedelta(days=90)
        _ensure_deal_stages(session, won_deal, template_version, admin, completed=True)
        if session.scalar(select(DealOwnershipSnapshot.id).where(DealOwnershipSnapshot.deal_id == won_deal.id)) is None:
            from app.modules.deals.service import snapshot_ownership

            snapshot_ownership(session, ctx, won_deal, prop, reason="deal_start", note="Demo closed-won ownership snapshot")

        # The original demo deals use fixed codes; sync before service-created samples allocate new ones.
        _sync_sequences(session, tenant.id)
        from app.core.permissions import ALL_PERMISSIONS

        seed_ctx = RequestContext(
            user_id=tenant_admin_user.id,
            tenant_id=tenant.id,
            email=tenant_admin_user.email,
            is_system_admin=False,
            permissions=ALL_PERMISSIONS,
            role_keys=frozenset({"tenant_admin"}),
        )
        seed_stage_sample_deals(
            session, seed_ctx, tenant, demo_branch, template_version, activation, tenant_admin_user, sales_user,
            state=state, district=district, tehsil=tehsil, village=village, salesperson2=sales2_user,
        )

        first_or_create(
            session,
            Task,
            defaults={
                "tenant_id": tenant.id,
                "created_by_id": tenant_admin_user.id,
                "title": "Obtain updated survey report",
                "description": "Upload the latest demarcation and survey report.",
                "priority": "high",
                "due_date": date.today() + timedelta(days=7),
                "assignee_id": tenant_admin_user.id,
                "property_id": prop.id,
                "deal_id": deal.id,
            },
            tenant_id=tenant.id,
            client_ref="demo-task-survey",
        )
        first_or_create(
            session,
            Notification,
            defaults={
                "tenant_id": tenant.id, "kind": "task_due", "title": "Survey report follow-up",
                "body": "Collect the updated survey report for the Kolar Road parcel.",
                "link": "/tasks", "entity_type": "task", "entity_id": "demo-task-survey",
            },
            tenant_id=tenant.id,
            user_id=tenant_admin_user.id,
            dedupe_key="demo-task-survey",
        )
        visit = first_or_create(
            session,
            SiteVisit,
            defaults={
                "tenant_id": tenant.id,
                "created_by_id": tenant_admin_user.id,
                "property_id": prop.id,
                "deal_id": deal.id,
                "title": "Initial Kolar Road site visit",
                "purpose": "Confirm access, frontage, and visible boundaries.",
                "scheduled_start": datetime.now(timezone.utc) + timedelta(days=2),
                "scheduled_end": datetime.now(timezone.utc) + timedelta(days=2, hours=2),
                "status": "scheduled",
                "meeting_point": "Kolar Road highway entrance",
            },
            tenant_id=tenant.id,
            client_ref="demo-visit-kolar-001",
        )
        first_or_create(
            session,
            SiteVisitAttendee,
            defaults={"user_id": sales_user.id, "role": "lead", "is_assigned": True, "attended": None},
            visit_id=visit.id,
            user_id=sales_user.id,
        )
        first_or_create(
            session,
            SiteVisitNote,
            defaults={
                "body": "Demo note: verify road access and confirm boundary markers with the owners.",
                "author_id": sales_user.id, "latitude": 23.1895, "longitude": 77.4342,
                "recorded_at": utcnow(), "created_at": utcnow(),
            },
            visit_id=visit.id,
            client_ref="demo-visit-note-001",
        )
        first_or_create(
            session,
            DealPaymentMilestone,
            defaults={
                "tenant_id": tenant.id,
                "branch_id": demo_branch.id,
                "created_by_id": admin.id,
                "deal_id": deal.id,
                "kind": "advance",
                "label": "Demonstration advance",
                "position": 1,
                "planned_amount": Decimal("10000000"),
                "currency": "INR",
                "due_date": date.today() + timedelta(days=30),
                "status": "planned",
                "approval_status": "pending_approval",
                "payee_owner_id": owner.id,
                "notes": "Demo payment milestone; no real payment recorded.",
            },
            tenant_id=tenant.id,
            deal_id=deal.id,
            label="Demonstration advance",
        )

        payment_milestone = session.scalar(
            select(DealPaymentMilestone).where(DealPaymentMilestone.tenant_id == tenant.id, DealPaymentMilestone.label == "Demonstration advance")
        )
        assign_demo_branch(session, ctx, payment_milestone, demo_branch.id, "payment_milestone")
        if session.scalar(select(Payment.id).where(Payment.deal_id == deal.id, Payment.reference == "DEMO-PAYMENT-001")) is None:
            payment = Payment(
                tenant_id=tenant.id, branch_id=demo_branch.id, deal_id=deal.id, milestone_id=payment_milestone.id,
                amount=Decimal("2500000"), currency="INR", paid_on=date.today() - timedelta(days=1),
                mode="bank_transfer", reference="DEMO-PAYMENT-001", payee_owner_id=owner.id,
                status="approved", recorded_by_id=admin.id, approved_by_id=admin.id,
                approved_at=utcnow(), decision_note="Synthetic payment for local development.",
                notes="Demo data only; no real funds were transferred.",
            )
            session.add(payment)
            payment_milestone.status = "partially_paid"
            payment_milestone.approval_status = "approved"
            payment_milestone.approved_by_id = admin.id
            payment_milestone.approved_at = utcnow()
        for existing_payment in session.scalars(select(Payment).where(Payment.deal_id == deal.id)):
            assign_demo_branch(session, ctx, existing_payment, demo_branch.id, "payment")

        # Seed an approved inventory revision through the same service used by the API.
        site = session.scalar(
            select(SiteRecord).where(SiteRecord.tenant_id == tenant.id, SiteRecord.plot_label == "Kolar Demo Parcel")
        )
        if site is None:
            site_data = {
                "property_type": "land_plot", "status": "available", "plot_label": "Kolar Demo Parcel",
                "area": {"value": "50", "unit": "acre"}, "length": {"value": "640", "unit": "ft"},
                "width": {"value": "330", "unit": "ft"}, "frontage": {"value": "180", "unit": "m"},
                "cut_dimensions": [], "edges": [],
                "road_access": {"road_type": "highway_frontage", "road_width": {"value": "18", "unit": "m"}, "access_notes": "Demo highway frontage."},
                "source": {"document_id": str(document.id), "map_label": "Kolar Road demo layout"},
                "location": {
                    "property_id": str(prop.id), "project_name": "Kolar Road Development",
                    "state_id": str(state.id), "district_id": str(district.id), "tehsil_id": str(tehsil.id),
                    "village_id": str(village.id), "address": prop.address,
                    "latitude": 23.1895, "longitude": 77.4342,
                },
                "notes": "Synthetic inventory record linked to the demo parcel.",
            }
            site = inventory_service.create_site(
                session, ctx, confirmed_code=inventory_service.peek(session, tenant.id, "site"),
                data=site_data, considered=[], note="Seeded demo inventory record",
            )
            session.flush()
        assign_demo_branch(session, ctx, site, demo_branch.id, "site_record")
        for revision in session.scalars(select(SiteRecordRevision).where(SiteRecordRevision.site_record_id == site.id)):
            assign_demo_branch(session, ctx, revision, demo_branch.id, "site_record_revision")
        if site.pending_revision_id:
            revision = session.get(SiteRecordRevision, site.pending_revision_id)
            inventory_service.approve(session, ctx, site, revision, "Approved demo inventory record")

        # Approved geometry and nearby features populate the map and scoring views.
        geometry = session.scalar(
            select(GeometryVersion).where(
                GeometryVersion.tenant_id == tenant.id, GeometryVersion.property_id == prop.id,
                GeometryVersion.notes == "Demo parcel outline",
            )
        )
        if geometry is None:
            outline = {
                "type": "Polygon",
                "coordinates": [[[77.4317, 23.1875], [77.4367, 23.1875], [77.4367, 23.1915], [77.4317, 23.1915], [77.4317, 23.1875]]],
            }
            geometry = maps_service.create_draft(
                session, ctx, tenant_id=tenant.id, prop=prop, geometry=outline,
                source="manual", confidence="high", notes="Demo parcel outline",
            )
            maps_service.submit(session, ctx, geometry)
            maps_service.approve(session, ctx, geometry, prop, note="Approved synthetic demo geometry")
        first_or_create(
            session, NearbyFeature,
            defaults={
                "tenant_id": tenant.id, "kind": "highway", "name": "NH-46 demo reference", "ref": "NH-46",
                "distance_m": 2500.0, "latitude": 23.1895, "longitude": 77.4342,
                "source": "demo_seed", "confidence": "high", "raw": {"synthetic": True},
            },
            tenant_id=tenant.id,
            property_id=prop.id,
            kind="highway",
            ref="NH-46",
        )
        first_or_create(
            session, NearbyFeature,
            defaults={
                "tenant_id": tenant.id, "kind": "city", "name": "Bhopal", "ref": "BPL",
                "distance_m": 8500.0, "latitude": 23.2599, "longitude": 77.4126,
                "source": "demo_seed", "confidence": "high", "raw": {"synthetic": True},
            },
            tenant_id=tenant.id,
            property_id=prop.id,
            kind="city",
            ref="BPL",
        )
        scoring_model = session.scalar(
            select(ScoringModel).where(ScoringModel.tenant_id == tenant.id, ScoringModel.is_active.is_(True))
        )
        if scoring_model is None:
            scoring_model = scoring_service.active_model(session, ctx)
        if session.scalar(select(DealScore.id).where(DealScore.deal_id == deal.id, DealScore.model_id == scoring_model.id)) is None:
            scoring_service.score_deal(session, ctx, deal)

        project = first_or_create(
            session,
            Project,
            defaults={
                "tenant_id": tenant.id, "created_by_id": admin.id, "property_id": prop.id, "branch_id": demo_branch.id,
                "name": "Kolar Residences",
                "project_type": "residential", "status": "planning",
                "address": "Kolar Road, Bhopal, Madhya Pradesh",
            },
            tenant_id=tenant.id,
            code="KOLAR-RESIDENCES",
            source_deal_id=won_deal.id,
        )
        assign_demo_branch(session, ctx, project, demo_branch.id, "project")
        broker = first_or_create(
            session,
            Broker,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "name": "Bhopal Land Partners", "email": "partners@example.com",
                "phone": "+91 98765 40000", "rera_number": "MP-RERA-DEMO-001",
                "commission_percent": Decimal("2.00"), "is_active": True, "bank_details": {},
            },
            tenant_id=tenant.id,
            referral_code="BHOPAL-PARTNER",
        )
        assign_demo_branch(session, ctx, broker, demo_branch.id, "broker")
        lead = first_or_create(
            session,
            Lead,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "created_by_id": admin.id, "email": "aarav@example.com",
                "phone": "+91 98765 40001", "source": "broker_referral", "status": "qualified",
                "broker_id": broker.id, "assigned_to_id": sales_user.id, "project_id": project.id,
                "attribution_expires_at": utcnow() + timedelta(days=60),
                "notes": "Demo buyer interested in a two-bedroom residence.",
            },
            tenant_id=tenant.id,
            name="Aarav Mehta",
        )
        assign_demo_branch(session, ctx, lead, demo_branch.id, "lead")
        sold_lead = first_or_create(
            session,
            Lead,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "created_by_id": admin.id, "email": "meera@example.com",
                "phone": "+91 98765 40002", "source": "direct", "status": "booked",
                "assigned_to_id": sales_user.id, "project_id": project.id,
                "notes": "Demo buyer with a completed unit booking.",
            },
            tenant_id=tenant.id,
            name="Meera Iyer",
        )
        assign_demo_branch(session, ctx, sold_lead, demo_branch.id, "lead")
        pending_lead = first_or_create(
            session,
            Lead,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "created_by_id": admin.id, "email": "priya@example.com",
                "phone": "+91 98765 40003", "source": "website", "status": "new",
                "assigned_to_id": sales_user.id, "project_id": project.id,
                "notes": "Demo prospect with a pending 48-hour unit reservation.",
            },
            tenant_id=tenant.id,
            name="Priya Nair",
        )
        assign_demo_branch(session, ctx, pending_lead, demo_branch.id, "lead")
        booked_unit = first_or_create(
            session, SalesUnit,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "unit_type": "2_bedroom", "area_sqft": Decimal("1250"),
                "base_price": Decimal("8500000"), "plc_charges": Decimal("250000"), "status": "booked", "lock_version": 1,
            },
            project_id=project.id,
            unit_number="A-204",
        )
        assign_demo_branch(session, ctx, booked_unit, demo_branch.id, "sales_unit")
        available_unit = first_or_create(
            session, SalesUnit,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "unit_type": "2_bedroom", "area_sqft": Decimal("1280"),
                "base_price": Decimal("8750000"), "plc_charges": Decimal("275000"), "status": "available", "lock_version": 0,
            },
            project_id=project.id,
            unit_number="A-205",
        )
        assign_demo_branch(session, ctx, available_unit, demo_branch.id, "sales_unit")
        pending_unit = first_or_create(
            session, SalesUnit,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "unit_type": "studio", "area_sqft": Decimal("620"),
                "base_price": Decimal("4200000"), "plc_charges": Decimal("100000"), "status": "soft_blocked", "lock_version": 1,
            },
            project_id=project.id,
            unit_number="C-102",
        )
        assign_demo_branch(session, ctx, pending_unit, demo_branch.id, "sales_unit")
        sold_unit = first_or_create(
            session, SalesUnit,
            defaults={
                "tenant_id": tenant.id, "branch_id": demo_branch.id, "unit_type": "3_bedroom", "area_sqft": Decimal("1620"),
                "base_price": Decimal("11200000"), "plc_charges": Decimal("350000"), "status": "sold", "lock_version": 2,
            },
            project_id=project.id,
            unit_number="B-301",
        )
        assign_demo_branch(session, ctx, sold_unit, demo_branch.id, "sales_unit")
        for assigned_unit in (booked_unit, pending_unit):
            existing_assignment = session.scalar(select(SalespersonInventoryAssignment).where(
                SalespersonInventoryAssignment.salesperson_user_id == sales_user.id,
                SalespersonInventoryAssignment.unit_id == assigned_unit.id,
            ))
            assignment = first_or_create(
                session, SalespersonInventoryAssignment,
                defaults={
                    "tenant_id": tenant.id, "branch_id": demo_branch.id,
                    "salesperson_user_id": sales_user.id, "unit_id": assigned_unit.id,
                    "assigned_by_id": broker_user.id,
                },
                salesperson_user_id=sales_user.id, unit_id=assigned_unit.id,
            )
            if existing_assignment is None:
                audit_service.record(
                    session, ctx, "inventory.assigned", "sales_unit", assigned_unit.id,
                    metadata={"salesperson_user_id": str(sales_user.id), "branch_id": str(demo_branch.id), "seeded_demo": True},
                )
            assignment.branch_id = demo_branch.id
            assignment.assigned_by_id = broker_user.id
        for assigned_deal in (deal, won_deal):
            first_or_create(
                session, DealAssignment,
                defaults={"role": "salesperson"},
                deal_id=assigned_deal.id, user_id=sales_user.id,
            )
        first_or_create(
            session, DealAssignment,
            defaults={"role": "salesperson"},
            deal_id=deal.id, user_id=sales_user.id,
        )
        first_or_create(
            session, DealAssignment,
            defaults={"role": "salesperson"},
            deal_id=won_deal.id, user_id=sales2_user.id,
        )
        booked_reservation = first_or_create(
            session, InventoryReservation,
            defaults={
                "tenant_id": tenant.id, "broker_id": broker.id, "reserved_by_id": admin.id,
                "token_amount": Decimal("250000"), "status": "converted",
                "expires_at": utcnow() + timedelta(hours=24), "reviewed_by_id": admin.id, "reviewed_at": utcnow(),
            },
            unit_id=booked_unit.id,
            lead_id=lead.id,
            receipt_reference="DEMO-TOKEN-A204",
        )
        assign_demo_branch(session, ctx, booked_reservation, demo_branch.id, "reservation")
        sold_reservation = first_or_create(
            session, InventoryReservation,
            defaults={
                "tenant_id": tenant.id, "reserved_by_id": admin.id, "token_amount": Decimal("300000"),
                "status": "converted", "expires_at": utcnow() - timedelta(days=30),
                "reviewed_by_id": admin.id, "reviewed_at": utcnow() - timedelta(days=31),
            },
            unit_id=sold_unit.id,
            lead_id=sold_lead.id,
            receipt_reference="DEMO-TOKEN-B301",
        )
        assign_demo_branch(session, ctx, sold_reservation, demo_branch.id, "reservation")
        active_reservation = first_or_create(
            session, InventoryReservation,
            defaults={
                "tenant_id": tenant.id, "reserved_by_id": admin.id,
                "token_amount": Decimal("100000"), "status": "active",
                "expires_at": utcnow() + timedelta(hours=48),
            },
            unit_id=pending_unit.id,
            lead_id=pending_lead.id,
            receipt_reference="DEMO-TOKEN-C102",
        )
        assign_demo_branch(session, ctx, active_reservation, demo_branch.id, "reservation")
        if active_reservation.status == "active":
            pending_unit.status = "soft_blocked"
        booking = first_or_create(
            session, Booking,
            defaults={"tenant_id": tenant.id, "status": "booked", "booked_at": utcnow() - timedelta(days=5), "agreement_reference": "DEMO-ATS-A204"},
            reservation_id=booked_reservation.id,
            unit_id=booked_unit.id,
            lead_id=lead.id,
        )
        assign_demo_branch(session, ctx, booking, demo_branch.id, "booking")
        sold_booking = first_or_create(
            session, Booking,
            defaults={"tenant_id": tenant.id, "status": "sold", "booked_at": utcnow() - timedelta(days=45), "agreement_reference": "DEMO-ATS-B301"},
            reservation_id=sold_reservation.id,
            unit_id=sold_unit.id,
            lead_id=sold_lead.id,
        )
        assign_demo_branch(session, ctx, sold_booking, demo_branch.id, "booking")
        milestones = [
            ("booking", "Booking amount", Decimal("10"), 1, "booking"),
            ("foundation", "Foundation completion", Decimal("30"), 2, "construction"),
            ("possession", "Possession", Decimal("60"), 3, "construction"),
        ]
        sales_milestones = []
        for key, name, percentage, position, trigger in milestones:
            milestone = first_or_create(
                session, SalesMilestone,
                defaults={
                    "tenant_id": tenant.id, "name": name, "percentage": percentage,
                    "position": position, "trigger": trigger,
                    "completed_at": utcnow() - timedelta(days=10) if key == "foundation" else None,
                },
                project_id=project.id,
                key=key,
            )
            assign_demo_branch(session, ctx, milestone, demo_branch.id, "project_payment_milestone")
            sales_milestones.append(milestone)
        notes = []
        gst_percent = Decimal(str((tenant.settings or {}).get("gst_percent", "0")))
        due_days = int((tenant.settings or {}).get("demand_due_days", 14))
        for current_booking in (booking, sold_booking):
            unit = session.get(SalesUnit, current_booking.unit_id)
            for milestone in sales_milestones[:2]:
                note = first_or_create(
                    session, DemandNote,
                    defaults={
                        "tenant_id": tenant.id, "description": milestone.name,
                        "principal_amount": ((unit.base_price + unit.plc_charges) * milestone.percentage / Decimal("100")).quantize(Decimal("0.01")),
                        "tax_amount": (((unit.base_price + unit.plc_charges) * milestone.percentage / Decimal("100")) * gst_percent / Decimal("100")).quantize(Decimal("0.01")),
                        "due_at": utcnow() + timedelta(days=due_days), "status": "due",
                    },
                    booking_id=current_booking.id,
                    milestone_key=milestone.key,
                )
                assign_demo_branch(session, ctx, note, demo_branch.id, "demand_note")
                notes.append(note)
        receipt_note = notes[0]
        receipt = first_or_create(
            session, BuyerPaymentReceipt,
            defaults={
                "tenant_id": tenant.id, "created_by_id": admin.id, "amount": Decimal("500000"),
                "paid_at": utcnow() - timedelta(days=2), "mode": "upi", "status": "approved",
                "reference": "DEMO-BUYER-RECEIPT-001", "reviewed_by_id": admin.id,
                "reviewed_at": utcnow() - timedelta(days=1), "review_note": "Approved demo part-payment.",
            },
            demand_note_id=receipt_note.id,
            reference="DEMO-BUYER-RECEIPT-001",
        )
        assign_demo_branch(session, ctx, receipt, demo_branch.id, "buyer_payment_receipt")
        if receipt.status == "approved":
            paid_amount = sum(
                session.scalars(
                    select(BuyerPaymentReceipt.amount).where(
                        BuyerPaymentReceipt.demand_note_id == receipt_note.id,
                        BuyerPaymentReceipt.status == "approved",
                    )
                ),
                Decimal("0"),
            )
            total_due = receipt_note.principal_amount + receipt_note.tax_amount
            receipt_note.status = "paid" if paid_amount >= total_due else "partially_paid"

        # ---- Extended demo cases: Feature Flags, Partner Portal, Chat & Activity Bot, Custom Workflow ----
        # 1. Reconcile Demo Land Company feature flags & bank/UPI details for PDF exports
        demo_settings = dict(tenant.settings or {})
        demo_settings.setdefault("features", dict(DEFAULT_FEATURES))
        demo_settings.setdefault(
            "bank_details",
            {
                "account_name": "Demo Land Company Escrow A/C",
                "bank_name": "HDFC Bank, MP Nagar Branch, Bhopal",
                "account_number": "50200084912345",
                "ifsc": "HDFC0000246",
                "upi_id": "demoland.escrow@hdfcbank",
            },
        )
        tenant.settings = demo_settings

        # 2. Second tenant with subset of features enabled (for System Admin Features testing)
        narmada_tenant = session.scalar(select(Tenant).where(Tenant.slug == "narmada-infra"))
        if narmada_tenant is None:
            narmada_tenant = create_tenant(
                session,
                ctx,
                name="Narmada Infra Ventures",
                slug="narmada-infra",
                country_code="IN",
                default_currency="INR",
            )
            seed_default_roles(session, narmada_tenant)
        narmada_roles = {
            r.key: r
            for r in session.scalars(select(Role).where(Role.tenant_id == narmada_tenant.id)).all()
        }
        if "tenant_admin" in narmada_roles:
            ensure_persona(
                session,
                narmada_tenant,
                narmada_roles["tenant_admin"],
                email="narmada-admin@example.com",
                name="Narmada Tenant Admin",
                title="Managing Director",
            )
        narmada_settings = dict(narmada_tenant.settings or {})
        narmada_settings.setdefault(
            "features",
            {
                **DEFAULT_FEATURES,
                "messaging": False,
                "partner_portal": False,
                "project_sales": False,
            },
        )
        narmada_tenant.settings = narmada_settings

        # 3. Channel Partner Portal persona, extra partner lead, and pending/paid commissions
        if "channel_partner" in roles:
            partner_user, _ = ensure_persona(
                session,
                tenant,
                roles["channel_partner"],
                email="partners@example.com",
                name="Bhopal Land Partners",
                title="Channel Partner",
                branch_id=demo_branch.id,
            )
            if broker.user_id is None:
                broker.user_id = partner_user.id
            if not broker.bank_details:
                broker.bank_details = {"bank_name": "ICICI Bank", "ifsc": "ICIC0000123"}

            first_or_create(
                session,
                Lead,
                defaults={
                    "tenant_id": tenant.id,
                    "branch_id": demo_branch.id,
                    "created_by_id": partner_user.id,
                    "email": "priya.nair@example.com",
                    "phone": "+91 98765 40099",
                    "source": "broker",
                    "status": "new",
                    "broker_id": broker.id,
                    "project_id": project.id,
                    "attribution_expires_at": utcnow() + timedelta(days=82),
                    "notes": "Looking for 2BHK near Kolar Road, budget 90L.",
                },
                tenant_id=tenant.id,
                name="Priya Nair",
            )
            sold_lead.broker_id = broker.id
            first_or_create(
                session,
                BrokerCommission,
                defaults={
                    "tenant_id": tenant.id,
                    "broker_id": broker.id,
                    "unit_id": booked_unit.id,
                    "lead_id": lead.id,
                    "base_amount": booked_unit.base_price + booked_unit.plc_charges,
                    "commission_percent": broker.commission_percent,
                    "commission_amount": ((booked_unit.base_price + booked_unit.plc_charges) * broker.commission_percent / Decimal("100")).quantize(Decimal("0.01")),
                    "status": "pending",
                },
                booking_id=booking.id,
            )
            first_or_create(
                session,
                BrokerCommission,
                defaults={
                    "tenant_id": tenant.id,
                    "broker_id": broker.id,
                    "unit_id": sold_unit.id,
                    "lead_id": sold_lead.id,
                    "base_amount": sold_unit.base_price + sold_unit.plc_charges,
                    "commission_percent": broker.commission_percent,
                    "commission_amount": ((sold_unit.base_price + sold_unit.plc_charges) * broker.commission_percent / Decimal("100")).quantize(Decimal("0.01")),
                    "status": "paid",
                    "payout_reference": "NEFT-COMM-2026-001",
                    "approved_by_id": admin.id,
                    "approved_at": utcnow() - timedelta(days=12),
                    "paid_by_id": admin.id,
                    "paid_at": utcnow() - timedelta(days=10),
                },
                booking_id=sold_booking.id,
            )

        # 4. Messaging rooms, @mention notification, and Deal Discuss activity bot post
        general_room = session.scalar(
            select(ChatRoom).where(ChatRoom.tenant_id == tenant.id, ChatRoom.kind == "group", ChatRoom.name == "General")
        )
        if general_room is None:
            general_room = ChatRoom(
                tenant_id=tenant.id,
                kind="group",
                name="General",
                created_by_id=admin.id,
            )
            session.add(general_room)
            session.flush()
        for member_u in (admin, sales_user, broker_user):
            first_or_create(
                session,
                ChatRoomMember,
                defaults={"tenant_id": tenant.id, "joined_at": utcnow() - timedelta(days=15)},
                room_id=general_room.id,
                user_id=member_u.id,
            )
        if not session.scalar(select(ChatMessage.id).where(ChatMessage.room_id == general_room.id)):
            session.add(
                ChatMessage(
                    tenant_id=tenant.id,
                    room_id=general_room.id,
                    sender_id=admin.id,
                    message_kind="text",
                    body="Welcome to LandForge Team Messaging! @sales please share site visit updates on Kolar Residences.",
                    created_at=utcnow() - timedelta(hours=4),
                )
            )

        deal_room = session.scalar(
            select(ChatRoom).where(ChatRoom.tenant_id == tenant.id, ChatRoom.kind == "deal", ChatRoom.deal_id == deal.id)
        )
        if deal_room is None:
            deal_room = ChatRoom(
                tenant_id=tenant.id,
                kind="deal",
                name=f"{deal.code} · {deal.title}",
                branch_id=demo_branch.id,
                deal_id=deal.id,
                created_by_id=admin.id,
            )
            session.add(deal_room)
            session.flush()
        for member_u in (admin, sales_user, broker_user):
            first_or_create(
                session,
                ChatRoomMember,
                defaults={"tenant_id": tenant.id, "joined_at": utcnow() - timedelta(days=5)},
                room_id=deal_room.id,
                user_id=member_u.id,
            )
        if not session.scalar(select(ChatMessage.id).where(ChatMessage.room_id == deal_room.id)):
            session.add(
                ChatMessage(
                    tenant_id=tenant.id,
                    room_id=deal_room.id,
                    sender_id=admin.id,
                    message_kind="activity",
                    body="🤖 Stage moved (forward): New Lead -> Initial Screening",
                    created_at=utcnow() - timedelta(days=1),
                )
            )
            session.add(
                ChatMessage(
                    tenant_id=tenant.id,
                    room_id=deal_room.id,
                    sender_id=admin.id,
                    message_kind="text",
                    body="Legal team is reviewing the 7/12 extract. Upload any updated survey PDFs here.",
                    created_at=utcnow() - timedelta(hours=3),
                )
            )

        # 5. Tenant-authored custom workflow template example
        custom_tpl = session.scalar(select(WorkflowTemplate).where(WorkflowTemplate.key == "tenant_fast_track"))
        if custom_tpl is None:
            custom_tpl = WorkflowTemplate(
                tenant_id=tenant.id,
                key="tenant_fast_track",
                name="Fast-Track Plot Acquisition",
                description="Streamlined 3-stage acquisition workflow authored by Demo Land Company.",
                land_types=["residential", "commercial"],
            )
            session.add(custom_tpl)
            session.flush()
            custom_ver = WorkflowTemplateVersion(
                template_id=custom_tpl.id,
                version=1,
                status="published",
                notes="Initial fast-track release",
                published_at=utcnow() - timedelta(days=7),
                published_by_id=admin.id,
            )
            session.add(custom_ver)
            session.flush()
            s1 = StageDefinition(
                version_id=custom_ver.id, key="screening", name="Quick Screening", position=1,
                category="screening", color="#2563eb", is_terminal=False, is_skippable=False, sla_days=3,
            )
            s2 = StageDefinition(
                version_id=custom_ver.id, key="diligence", name="Title & Survey Check", position=2,
                category="diligence", color="#7c3aed", is_terminal=False, is_skippable=False, sla_days=7,
            )
            s3 = StageDefinition(
                version_id=custom_ver.id, key="closed", name="Closed / Acquired", position=3,
                category="closed", color="#16a34a", is_terminal=True, is_skippable=False, sla_days=None,
            )
            session.add_all([s1, s2, s3])
            session.flush()
            session.add(
                ChecklistItemDefinition(
                    stage_id=s1.id, key="khasra_verify", label="Verify Khasra & ownership split", position=1, is_required=True,
                )
            )
            session.add(
                ChecklistItemDefinition(
                    stage_id=s2.id, key="encumbrance_clear", label="Encumbrance certificate clear", position=1, is_required=True,
                )
            )

        from seed_whatsapp_and_leads import seed_leads_and_whatsapp

        seed_leads_and_whatsapp(session, tenant, demo_branch, tenant_admin_user, sales_user, project)
        _sync_sequences(session, tenant.id)
        session.commit()
        print(f"Admin: {ADMIN_EMAIL}")
        print(f"Tenant: {tenant.name} ({tenant.slug})")
        print(f"Property: {prop.code} — {prop.name}")
        print(f"Deal: {deal.code} — {deal.title}")
        print(f"Sales project: {project.code} — {project.name}")
        print(f"Demo branch: {demo_branch.code} — {demo_branch.name}")
        print("Demo logins: developer@example.com, tenant-admin@example.com, broker@example.com, sales@example.com (Salesperson), accounts@example.com, builder@example.com")
        print("Seeded owners, acquisition workflows, documents, inventory, map data, tasks, visits, scoring, and sales/billing examples.")


if __name__ == "__main__":
    main()

# Local Git-change test comment; this has no runtime effect.
# Local Git-change test comment; this has no runtime effect.
