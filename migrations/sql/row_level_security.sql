-- PostgreSQL row-level security for tenant isolation (Milestone 8).
-- Apply after the schema migrations. The API sets `app.tenant_id` per transaction
-- (see app.core.db.apply_tenant_guc). The API role must NOT be a superuser or table
-- owner, otherwise RLS is bypassed. The worker processes jobs across tenants and should
-- connect with a separate role that has BYPASSRLS.
--
-- Identity tables (tenant_memberships, roles, role_permissions, tenant_invitations) are
-- read before a tenant is resolved and are protected by service-layer checks instead.

DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'branches', 'salesperson_inventory_assignments',
    'owners', 'owner_contacts', 'properties', 'property_assignments', 'property_owners',
    'deals', 'deal_assignments', 'deal_stages', 'deal_checklist_items', 'deal_stage_transitions',
    'deal_ownership_snapshots', 'due_diligence_items', 'negotiation_entries',
    'agreements', 'tasks', 'documents', 'document_versions', 'document_reviews', 'document_access_grants',
    'required_document_rules', 'map_uploads', 'map_processing_runs',
    'geometry_versions', 'nearby_features', 'payment_milestones', 'payments', 'site_visits',
    'site_visit_attendees', 'site_visit_notes', 'site_visit_media',
    'site_records', 'site_record_revisions', 'scoring_models', 'deal_scores',
    'notifications', 'device_push_tokens', 'tenant_sequences', 'tenant_workflow_activations',
    'tenant_template_permissions',
    'projects', 'sales_units', 'brokers', 'broker_commissions', 'sales_leads', 'sales_lead_activities', 'sales_call_logs',
    'inventory_reservations', 'sales_bookings', 'project_payment_milestones',
    'buyer_demand_notes', 'buyer_payment_receipts',
    'chat_rooms', 'chat_room_members', 'chat_messages', 'chat_attachments',
    'whatsapp_accounts', 'whatsapp_templates', 'whatsapp_flows', 'whatsapp_flow_executions',
    'whatsapp_broadcasts', 'whatsapp_conversations', 'whatsapp_messages', 'whatsapp_transactions',
    'integration_connections', 'integration_logs'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)::uuid) '
      'WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true)::uuid)', t);
  END LOOP;
END $$;

-- Shared catalogue tables (tenant_id NULL = system row) allow reading system rows.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['document_classes', 'geo_units', 'audit_events', 'background_jobs', 'workflow_templates'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_or_system ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_or_system ON %I USING (tenant_id IS NULL OR tenant_id = current_setting(''app.tenant_id'', true)::uuid)', t);
  END LOOP;
END $$;

-- Audit log is append-only for the application role.
REVOKE UPDATE, DELETE ON audit_events FROM PUBLIC;
