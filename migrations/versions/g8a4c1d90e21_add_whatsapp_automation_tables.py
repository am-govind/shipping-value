"""Add Meta WhatsApp Business, Automation Flow, Broadcast, and Billing tables."""

from alembic import op
import sqlalchemy as sa

revision = "g8a4c1d90e21"
down_revision = "d8f1b2c3e4a9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "whatsapp_accounts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("business_name", sa.String(200), nullable=False, server_default="LandForge CRM"),
        sa.Column("waba_id", sa.String(120), nullable=True, index=True),
        sa.Column("phone_number_id", sa.String(120), nullable=True, index=True),
        sa.Column("display_phone_number", sa.String(40), nullable=True),
        sa.Column("access_token", sa.Text(), nullable=True),
        sa.Column("app_secret", sa.String(200), nullable=True),
        sa.Column("webhook_verify_token", sa.String(120), nullable=False, server_default="landcrm-meta-verify"),
        sa.Column("status", sa.String(24), nullable=False, server_default="disconnected"),
        sa.Column("connected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("auto_topup_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("credit_balance", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
        sa.Column("used_credits", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
        sa.Column("currency", sa.String(8), nullable=False, server_default="INR"),
        sa.Column("category_rates", sa.JSON(), nullable=False, server_default='{"MARKETING":"0.90","UTILITY":"0.15","AUTHENTICATION":"0.15"}'),
        sa.Column("profile_about", sa.String(300), nullable=True),
        sa.Column("profile_category", sa.String(120), nullable=True),
        sa.UniqueConstraint("tenant_id", name="uq_whatsapp_account_tenant"),
    )

    op.create_table(
        "whatsapp_templates",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(120), nullable=False, index=True),
        sa.Column("category", sa.String(32), nullable=False, server_default="MARKETING"),
        sa.Column("language", sa.String(16), nullable=False, server_default="en"),
        sa.Column("status", sa.String(24), nullable=False, server_default="APPROVED"),
        sa.Column("header_type", sa.String(24), nullable=False, server_default="NONE"),
        sa.Column("header_text", sa.String(300), nullable=True),
        sa.Column("header_media_url", sa.Text(), nullable=True),
        sa.Column("body_text", sa.Text(), nullable=False),
        sa.Column("footer_text", sa.String(200), nullable=True),
        sa.Column("buttons", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("variable_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sample_values", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("meta_template_id", sa.String(120), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("tenant_id", "name", "language", name="uq_whatsapp_template_name_lang"),
    )

    op.create_table(
        "whatsapp_flows",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.String(500), nullable=True),
        sa.Column("category", sa.String(32), nullable=False, server_default="incoming"),
        sa.Column("trigger_type", sa.String(40), nullable=False, server_default="keyword_or_any"),
        sa.Column("trigger_config", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("run_mode", sa.String(20), nullable=False, server_default="every_time"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("nodes", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("edges", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("entered_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sent_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_by_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
    )

    op.create_table(
        "whatsapp_flow_executions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("flow_id", sa.Uuid(), sa.ForeignKey("whatsapp_flows.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("contact_phone", sa.String(40), nullable=False),
        sa.Column("lead_id", sa.Uuid(), sa.ForeignKey("sales_leads.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("current_node_id", sa.String(80), nullable=True),
        sa.Column("variables", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("status", sa.String(24), nullable=False, server_default="active"),
        sa.Column("last_step_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_wa_flow_exec_phone", "whatsapp_flow_executions", ["tenant_id", "contact_phone", "status"])

    op.create_table(
        "whatsapp_broadcasts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("broadcast_type", sa.String(32), nullable=False, server_default="individual"),
        sa.Column("template_id", sa.Uuid(), sa.ForeignKey("whatsapp_templates.id", ondelete="RESTRICT"), nullable=False, index=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="draft"),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("total_recipients", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sent_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("delivered_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("failed_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("estimated_cost", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
        sa.Column("actual_cost", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
        sa.Column("recipients", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("variable_mapping", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("created_by_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
    )

    op.create_table(
        "whatsapp_conversations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("contact_phone", sa.String(40), nullable=False, index=True),
        sa.Column("contact_name", sa.String(200), nullable=True),
        sa.Column("lead_id", sa.Uuid(), sa.ForeignKey("sales_leads.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("last_message_at", sa.DateTime(timezone=True), nullable=True, index=True),
        sa.Column("last_message_preview", sa.String(300), nullable=True),
        sa.Column("unread_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(20), nullable=False, server_default="open"),
        sa.Column("window_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("tenant_id", "contact_phone", name="uq_whatsapp_conv_phone"),
    )

    op.create_table(
        "whatsapp_messages",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), sa.ForeignKey("whatsapp_conversations.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("direction", sa.String(16), nullable=False),
        sa.Column("message_type", sa.String(24), nullable=False, server_default="text"),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("template_name", sa.String(120), nullable=True),
        sa.Column("meta_message_id", sa.String(120), nullable=True, index=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="sent"),
        sa.Column("category", sa.String(32), nullable=True),
        sa.Column("cost", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
        sa.Column("broadcast_id", sa.Uuid(), sa.ForeignKey("whatsapp_broadcasts.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("flow_id", sa.Uuid(), sa.ForeignKey("whatsapp_flows.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("payload", sa.JSON(), nullable=False, server_default="{}"),
        sa.Column("error_message", sa.String(500), nullable=True),
    )
    op.create_index("ix_wa_msg_conv_created", "whatsapp_messages", ["tenant_id", "conversation_id", "created_at"])

    op.create_table(
        "whatsapp_transactions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("balance_after", sa.Numeric(14, 2), nullable=False),
        sa.Column("category", sa.String(32), nullable=True),
        sa.Column("description", sa.String(300), nullable=False),
        sa.Column("reference", sa.String(120), nullable=True),
        sa.Column("broadcast_id", sa.Uuid(), sa.ForeignKey("whatsapp_broadcasts.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("message_id", sa.Uuid(), sa.ForeignKey("whatsapp_messages.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
    )
    op.create_index("ix_wa_tx_tenant_created", "whatsapp_transactions", ["tenant_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_wa_tx_tenant_created", table_name="whatsapp_transactions")
    op.drop_table("whatsapp_transactions")
    op.drop_index("ix_wa_msg_conv_created", table_name="whatsapp_messages")
    op.drop_table("whatsapp_messages")
    op.drop_table("whatsapp_conversations")
    op.drop_table("whatsapp_broadcasts")
    op.drop_index("ix_wa_flow_exec_phone", table_name="whatsapp_flow_executions")
    op.drop_table("whatsapp_flow_executions")
    op.drop_table("whatsapp_flows")
    op.drop_table("whatsapp_templates")
    op.drop_table("whatsapp_accounts")
