"""Idempotent realistic sample data for Leads, Call Logs, and the WhatsApp Automation suite."""

from __future__ import annotations

import os
import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "apps" / "api") not in sys.path:
    sys.path.insert(0, str(ROOT / "apps" / "api"))

import app.models  # noqa: F401
from app.core.container import build_container
from app.core.db import utcnow
from app.modules.branches.models import Branch
from app.modules.identity.models import Tenant, User
from app.modules.sales.models import CallLog, Lead, LeadActivity, Project
from app.modules.whatsapp.engine import generate_flow_from_text
from app.modules.whatsapp.models import (
    WhatsAppAccount,
    WhatsAppBroadcast,
    WhatsAppConversation,
    WhatsAppFlow,
    WhatsAppMessage,
    WhatsAppTemplate,
    WhatsAppTransaction,
)


SAMPLE_LEADS = [
    {
        "name": "Nivesh Realty",
        "phone": "+91-9000000001",
        "email": "nivesh@example.com",
        "source": "whatsapp",
        "primary_source": "manual",
        "status": "visit_completed",
        "priority": "high",
        "city": "Raipur",
        "budget": "₹80L - 1.2 Cr",
        "listing_type": "buy",
        "construction_status": "ready_to_move",
        "property_type": "residential",
        "bhk_config": "3 BHK",
        "tags": ["self_onboarding", "site_visit_done", "hot"],
        "is_starred": True,
        "latest_remark": "Follow-up scheduled for final pricing discussion",
    },
    {
        "name": "Achievers Estates",
        "phone": "+91-9000000002",
        "email": "achievers@example.com",
        "source": "whatsapp",
        "primary_source": "whatsapp",
        "status": "new",
        "priority": "medium",
        "city": "Bengaluru",
        "budget": "₹1.2 Cr - 1.8 Cr",
        "listing_type": "buy",
        "construction_status": "under_construction",
        "property_type": "plot",
        "bhk_config": "Plot",
        "tags": ["corner_plot", "nri_buyer"],
        "is_starred": False,
        "latest_remark": "WhatsApp enquiry bot captured location & budget",
    },
    {
        "name": "Vrindavan Bhumi Infratech",
        "phone": "+91-9000000003",
        "alt_phone": "+91-9000000013",
        "email": "vrindavan@example.com",
        "source": "website",
        "primary_source": "website",
        "status": "visit_booked",
        "priority": "urgent",
        "city": "Hyderabad",
        "budget": "₹2.0 Cr+",
        "listing_type": "buy",
        "construction_status": "ready_to_move",
        "property_type": "commercial",
        "bhk_config": "4+ BHK",
        "tags": ["commercial", "visit_saturday"],
        "is_starred": True,
        "latest_remark": "Confirmed Saturday 11:00 AM site visit",
    },
    {
        "name": "Mukesh Raj",
        "phone": "+91-9000000004",
        "email": "mukesh@example.com",
        "source": "walk_in",
        "primary_source": "walk_in",
        "status": "qualified",
        "priority": "high",
        "city": "Bengaluru",
        "budget": "₹65L - 90L",
        "listing_type": "buy",
        "construction_status": "under_construction",
        "property_type": "residential",
        "bhk_config": "2 BHK",
        "tags": ["walk_in", "loan_preapproved"],
        "is_starred": False,
        "is_walk_in": True,
        "latest_remark": "Walked into Kolar Residences site office",
    },
    {
        "name": "Swapnshilp Realty",
        "phone": "+91-9000000005",
        "email": "swapnshilp@example.com",
        "source": "broker",
        "primary_source": "broker",
        "status": "under_negotiation",
        "priority": "high",
        "city": "Pune",
        "budget": "₹1.5 Cr - 2.0 Cr",
        "listing_type": "buy",
        "construction_status": "ready_to_move",
        "property_type": "villa",
        "bhk_config": "4+ BHK",
        "tags": ["channel_partner", "negotiation"],
        "is_starred": True,
        "latest_remark": "Requested 3% CLP early-payment discount",
    },
    {
        "name": "Oriana Spaces",
        "phone": "+91-9000000006",
        "email": "oriana@example.com",
        "source": "direct",
        "primary_source": "manual",
        "status": "contacted",
        "priority": "low",
        "city": "Mumbai",
        "budget": "₹90L - 1.1 Cr",
        "listing_type": "rent",
        "construction_status": "ready_to_move",
        "property_type": "commercial",
        "bhk_config": "Plot",
        "tags": ["callback_requested"],
        "is_starred": False,
        "latest_remark": "Shared brochure PDF on WhatsApp",
    },
    {
        "name": "SSDN Properties",
        "phone": "+91-9000000007",
        "email": "ssdn@example.com",
        "source": "whatsapp",
        "primary_source": "whatsapp",
        "status": "cold",
        "priority": "low",
        "city": "Bhopal",
        "budget": "₹45L - 60L",
        "listing_type": "buy",
        "construction_status": "under_construction",
        "property_type": "plot",
        "bhk_config": "Plot",
        "tags": ["nurture_sequence"],
        "is_starred": False,
        "latest_remark": "Enrolled in Cold Leads stage nurture",
    },
]


def seed_leads_and_whatsapp(
    session: Session,
    tenant: Tenant,
    branch: Branch | None,
    admin_user: User,
    sales_user: User,
    project: Project | None,
) -> None:
    now = utcnow()
    lead_objs: list[Lead] = []

    for idx, item in enumerate(SAMPLE_LEADS):
        existing = session.scalar(
            select(Lead).where(Lead.tenant_id == tenant.id, Lead.phone == item["phone"])
        )
        if existing is None:
            existing = Lead(
                tenant_id=tenant.id,
                branch_id=branch.id if branch else None,
                created_by_id=admin_user.id,
                assigned_to_id=sales_user.id if idx % 2 == 0 else admin_user.id,
                secondary_staff_id=admin_user.id if idx % 2 == 0 else sales_user.id,
                project_id=project.id if project else None,
                **item,
            )
            session.add(existing)
            session.flush()
            session.add(
                LeadActivity(
                    tenant_id=tenant.id,
                    branch_id=branch.id if branch else None,
                    lead_id=existing.id,
                    activity_type="note",
                    occurred_at=now - timedelta(hours=idx + 2),
                    summary=item["latest_remark"],
                    status_after=item["status"],
                    created_by_id=sales_user.id,
                )
            )
        lead_objs.append(existing)

    # Seed Call Logs if none exist for tenant
    has_calls = session.scalar(select(CallLog.id).where(CallLog.tenant_id == tenant.id))
    if not has_calls:
        call_specs = [
            (lead_objs[0], "outgoing", "answered", 185, 1, "Discussed corner plot availability and token amount"),
            (lead_objs[2], "outgoing", "dialed", 109, 3, "Confirmed Saturday 11 AM site visit with family"),
            (lead_objs[3], "incoming", "answered", 242, 5, "Walk-in follow-up on 2 BHK floor plan"),
            (lead_objs[4], "outgoing", "answered", 318, 12, "Negotiating CLP milestone payment terms"),
            (lead_objs[5], "outgoing", "not_answered", 0, 18, "No answer, sent WhatsApp brochure"),
            (lead_objs[1], "outgoing", "dialed", 74, 26, "Initial qualification call"),
            (lead_objs[6], "outgoing", "not_answered", 0, 48, "Line busy, scheduled callback"),
        ]
        for lead, direction, status, dur, hours_ago, note in call_specs:
            session.add(
                CallLog(
                    tenant_id=tenant.id,
                    branch_id=branch.id if branch else None,
                    created_by_id=sales_user.id,
                    lead_id=lead.id,
                    staff_id=sales_user.id,
                    lead_name=lead.name,
                    phone=lead.phone or "+919000000000",
                    direction=direction,
                    status=status,
                    duration_sec=dur,
                    occurred_at=now - timedelta(hours=hours_ago),
                    before_stage=lead.status,
                    after_stage=lead.status,
                    notes=note,
                )
            )

    # WhatsApp Account
    acc = session.scalar(select(WhatsAppAccount).where(WhatsAppAccount.tenant_id == tenant.id))
    if acc is None:
        acc = WhatsAppAccount(
            tenant_id=tenant.id,
            business_name="LandForge Realty",
            waba_id="100000000000001",
            phone_number_id="100000000000002",
            display_phone_number="+91 90000 00000",
            access_token="demo:meta_system_token",
            webhook_verify_token=f"lf_{tenant.id.hex[:12]}",
            status="connected",
            connected_at=now - timedelta(days=45),
            auto_topup_enabled=True,
            credit_balance=Decimal("892.10"),
            used_credits=Decimal("1420.50"),
            currency="INR",
        )
        session.add(acc)
        session.flush()

    # WhatsApp Templates
    tpl_specs = [
        ("diwali_offer_5", "MARKETING", "TEXT", "Best Deal of the Year!", "Hi {{1}}, only 5 days left to grab our festive plot offer at {{2}}!", "Reply STOP to opt out"),
        ("enquiry_template", "MARKETING", "NONE", None, "Hi {{1}}, thank you for your enquiry on LandForge CRM! Would you like to book a site visit?", "LandForge Realty"),
        ("site_visit_confirm", "UTILITY", "TEXT", "Site Visit Confirmed", "Hi {{1}}, your site visit for {{2}} is confirmed for {{3}}.", "See you soon!"),
        ("brochure_share", "UTILITY", "IMAGE", None, "Hi {{1}}, here is the official brochure and floor plan for {{2}}.", None),
        ("otp_verify", "AUTHENTICATION", "NONE", None, "Your LandForge verification code is {{1}}. Valid for 10 minutes.", None),
    ]
    templates: list[WhatsAppTemplate] = []
    for name, cat, htype, htext, body, footer in tpl_specs:
        tpl = session.scalar(
            select(WhatsAppTemplate).where(WhatsAppTemplate.tenant_id == tenant.id, WhatsAppTemplate.name == name)
        )
        if tpl is None:
            tpl = WhatsAppTemplate(
                tenant_id=tenant.id,
                name=name,
                category=cat,
                language="en",
                status="APPROVED",
                header_type=htype,
                header_text=htext,
                body_text=body,
                footer_text=footer,
                variable_count=body.count("{{"),
                last_synced_at=now,
            )
            session.add(tpl)
            session.flush()
        templates.append(tpl)

    # WhatsApp Flows
    if session.scalar(select(WhatsAppFlow.id).where(WhatsAppFlow.tenant_id == tenant.id)) is None:
        sv_graph = generate_flow_from_text("", preset="site_visit_booking")
        enq_graph = generate_flow_from_text("", preset="enquiry_bot")
        flows = [
            WhatsAppFlow(
                tenant_id=tenant.id,
                name=sv_graph["name"],
                description="Qualifies location, budget, date/time and confirms site visit slot",
                category="incoming",
                trigger_type="keyword_or_any",
                run_mode="every_time",
                is_active=True,
                nodes=sv_graph["nodes"],
                edges=sv_graph["edges"],
                entered_count=42,
                sent_count=118,
                created_by_id=admin_user.id,
            ),
            WhatsAppFlow(
                tenant_id=tenant.id,
                name=enq_graph["name"],
                description="Instant WhatsApp lead qualification & CRM capture",
                category="lead_added",
                trigger_type="lead_created",
                run_mode="once",
                is_active=True,
                nodes=enq_graph["nodes"],
                edges=enq_graph["edges"],
                entered_count=29,
                sent_count=84,
                created_by_id=admin_user.id,
            ),
            WhatsAppFlow(
                tenant_id=tenant.id,
                name="Cold Leads · Stage nurture",
                description="On enter · 5 follow-ups",
                category="stage_nurture",
                trigger_type="stage_enter",
                trigger_config={"stage": "Cold Leads"},
                run_mode="once",
                is_active=True,
                nodes=enq_graph["nodes"][:2],
                edges=enq_graph["edges"][:1],
                entered_count=14,
                sent_count=28,
                created_by_id=admin_user.id,
            ),
            WhatsAppFlow(
                tenant_id=tenant.id,
                name="Visit Booked · Reminder",
                description="Sends 24h & 2h site visit reminders",
                category="reminder",
                trigger_type="stage_enter",
                trigger_config={"stage": "Visit Booked"},
                run_mode="every_time",
                is_active=False,
                nodes=sv_graph["nodes"][:2],
                edges=sv_graph["edges"][:1],
                entered_count=9,
                sent_count=9,
                created_by_id=admin_user.id,
            ),
        ]
        session.add_all(flows)

    # WhatsApp Broadcasts, Conversations, Messages & Transactions
    if session.scalar(select(WhatsAppBroadcast.id).where(WhatsAppBroadcast.tenant_id == tenant.id)) is None:
        bc1 = WhatsAppBroadcast(
            tenant_id=tenant.id,
            name="Diwali Plot Offer",
            broadcast_type="individual",
            template_id=templates[0].id,
            status="sent",
            sent_at=now - timedelta(hours=3),
            total_recipients=154,
            sent_count=154,
            delivered_count=148,
            failed_count=0,
            estimated_cost=Decimal("138.60"),
            actual_cost=Decimal("138.60"),
            created_by_id=admin_user.id,
        )
        bc2 = WhatsAppBroadcast(
            tenant_id=tenant.id,
            name="Kolar Residences Site Visit Invite",
            broadcast_type="stage_nurturing",
            template_id=templates[2].id,
            status="sent",
            sent_at=now - timedelta(days=2),
            total_recipients=40,
            sent_count=38,
            delivered_count=36,
            failed_count=2,
            estimated_cost=Decimal("6.00"),
            actual_cost=Decimal("5.70"),
            created_by_id=sales_user.id,
        )
        session.add_all([bc1, bc2])
        session.flush()

        # Conversations & 7-day activity for Overview chart + Inbox + Billing table
        for idx, lead in enumerate(lead_objs[:4]):
            conv = WhatsAppConversation(
                tenant_id=tenant.id,
                contact_phone=lead.phone or f"+91980000000{idx}",
                contact_name=lead.name,
                lead_id=lead.id,
                last_message_at=now - timedelta(hours=idx * 4 + 1),
                last_message_preview=f"Hi {lead.name}, thank you for your interest in Kolar Residences!",
                unread_count=1 if idx == 0 else 0,
                status="open",
            )
            session.add(conv)
            session.flush()

            m_out = WhatsAppMessage(
                tenant_id=tenant.id,
                conversation_id=conv.id,
                direction="outbound",
                message_type="template",
                body=f"Hi {lead.name}, only 5 days left to grab our festive plot offer at Kolar Residences!",
                template_name=templates[0].name,
                meta_message_id=f"wamid.demo.out.{idx}",
                status="delivered",
                category="MARKETING",
                cost=Decimal("0.90"),
                broadcast_id=bc1.id,
            )
            m_out.created_at = now - timedelta(days=idx % 5, hours=2)
            m_in = WhatsAppMessage(
                tenant_id=tenant.id,
                conversation_id=conv.id,
                direction="inbound",
                message_type="text",
                body="Please share the 3 BHK floor plan and Saturday visit timings.",
                meta_message_id=f"wamid.demo.in.{idx}",
                status="delivered",
                category="SERVICE",
                cost=Decimal("0.00"),
            )
            m_in.created_at = now - timedelta(days=idx % 5, hours=1)
            session.add_all([m_out, m_in])

        session.add_all([
            WhatsAppTransaction(
                tenant_id=tenant.id,
                kind="credit_topup",
                amount=Decimal("1000.00"),
                balance_after=Decimal("1030.70"),
                description="Razorpay credit top-up",
                reference="rzp_live_982104",
                actor_id=admin_user.id,
            ),
            WhatsAppTransaction(
                tenant_id=tenant.id,
                kind="message_debit",
                amount=Decimal("-138.60"),
                balance_after=Decimal("892.10"),
                category="MARKETING",
                description="Broadcast: Diwali Plot Offer (154 recipients)",
                broadcast_id=bc1.id,
                actor_id=admin_user.id,
            ),
        ])


def main() -> None:
    sf = build_container().session_factory
    with sf() as session:
        tenant = session.scalar(select(Tenant).order_by(Tenant.created_at))
        if tenant is None:
            raise RuntimeError("No tenant found; run scripts/bootstrap_demo.py first")
        branch = session.scalar(select(Branch).where(Branch.tenant_id == tenant.id))
        admin_user = session.scalar(select(User).where(User.email == "tenant-admin@example.com")) or session.scalar(select(User))
        sales_user = session.scalar(select(User).where(User.email == "sales@example.com")) or admin_user
        project = session.scalar(select(Project).where(Project.tenant_id == tenant.id))
        seed_leads_and_whatsapp(session, tenant, branch, admin_user, sales_user, project)
        session.commit()
        print(f"Seeded Leads, Call Logs, and WhatsApp Automation sample data for tenant {tenant.name}.")


if __name__ == "__main__":
    main()
