-- ARK-33 (SEC-2) -- a record can only be linked to the same customer's records.
--
-- A foreign key proves the linked record exists, not whose it is, and row security checks
-- only the row being written. So about 70 links between tables (mostly Funding, Marketing
-- and prospect research) accepted another customer's record id from a signed-in customer
-- writing to the database directly. Nothing of the other customer's was shown, but the link
-- itself was wrong, and it could stop them deleting their own record.
--
-- Older tables have a hand-written trigger each. These two are generic: a table names its
-- links as (column, linked table) pairs. They apply to every caller, background jobs
-- included, and run only when the link itself changes, so an old row can still be edited.
-- scripts/test-linked-records-same-customer.mjs reads every foreign key from the database
-- and attacks it, so a new unguarded link fails CI.

-- Both tables carry business_id. A linked row with no business (a built-in role) is shared.
create function core.enforce_same_customer_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_column text;
  v_linked_business uuid;
begin
  for i in 0 .. tg_nargs - 1 by 2 loop
    v_column := tg_argv[i];
    continue when v_new ->> v_column is null;
    continue when tg_op = 'UPDATE'
      and v_new -> v_column = v_old -> v_column and v_new -> 'business_id' = v_old -> 'business_id';
    execute format('select business_id from %s where id = $1', tg_argv[i + 1]::regclass)
      into v_linked_business using (v_new ->> v_column)::uuid;
    if v_linked_business <> (v_new ->> 'business_id')::uuid then
      raise exception '% does not belong to this business', v_column using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

-- As above, where either side is kept per workspace: the workspace's business counts.
create function discovery.enforce_same_customer_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_column text;
  v_linked jsonb;
begin
  for i in 0 .. tg_nargs - 1 by 2 loop
    v_column := tg_argv[i];
    continue when v_new ->> v_column is null;
    continue when tg_op = 'UPDATE' and v_new -> v_column = v_old -> v_column
      and v_new -> 'workspace_id' is not distinct from v_old -> 'workspace_id'
      and v_new -> 'business_id' is not distinct from v_old -> 'business_id';
    execute format('select to_jsonb(r) from %s r where id = $1', tg_argv[i + 1]::regclass)
      into v_linked using (v_new ->> v_column)::uuid;
    continue when v_linked is null; -- no such record: the foreign key refuses it
    -- The same workspace is the same business; only look further when they differ.
    continue when v_linked ->> 'workspace_id' = v_new ->> 'workspace_id';
    if discovery.row_business_id(v_linked) is distinct from discovery.row_business_id(v_new) then
      raise exception '% does not belong to this business', v_column using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

create function discovery.row_business_id(p_row jsonb)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (p_row ->> 'business_id')::uuid,
    (select p.business_id from discovery.workspaces w join discovery.products p on p.id = w.product_id
     where w.id = (p_row ->> 'workspace_id')::uuid)
  );
$$;

revoke execute on function core.enforce_same_customer_links() from public, anon, authenticated;
revoke execute on function discovery.enforce_same_customer_links() from public, anon, authenticated;
revoke execute on function discovery.row_business_id(jsonb) from public, anon, authenticated;

create trigger same_customer_links before insert or update of parent_id, business_id on core.item_categories
  for each row execute function core.enforce_same_customer_links('parent_id', 'core.item_categories');
create trigger same_customer_links before insert or update of category_id, business_id on core.items
  for each row execute function core.enforce_same_customer_links('category_id', 'core.item_categories');
create trigger same_customer_links before insert or update of content_reference, business_id on crm.interaction
  for each row execute function core.enforce_same_customer_links('content_reference', 'core.messages');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.contacts
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of contact_id, prospect_id, workspace_id on discovery.conversations
  for each row execute function discovery.enforce_same_customer_links('contact_id', 'discovery.contacts', 'prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of attachment_id, round_id, supersedes_id, business_id on discovery.data_room_items
  for each row execute function core.enforce_same_customer_links('attachment_id', 'core.attachments', 'round_id', 'discovery.funding_rounds', 'supersedes_id', 'discovery.data_room_items');
create trigger same_customer_links before insert or update of data_room_item_id, investor_id, business_id on discovery.data_room_shares
  for each row execute function core.enforce_same_customer_links('data_room_item_id', 'discovery.data_room_items', 'investor_id', 'discovery.investors');
create trigger same_customer_links before insert or update of icp_id, workspace_id on discovery.discovery_definitions
  for each row execute function discovery.enforce_same_customer_links('icp_id', 'discovery.icp_profiles');
create trigger same_customer_links before insert or update of investor_id, round_id, business_id on discovery.due_diligence_items
  for each row execute function core.enforce_same_customer_links('investor_id', 'discovery.investors', 'round_id', 'discovery.funding_rounds');
create trigger same_customer_links before insert or update of icp_id, workspace_id on discovery.icp_profile_versions
  for each row execute function discovery.enforce_same_customer_links('icp_id', 'discovery.icp_profiles');
create trigger same_customer_links before insert or update of contact_id, investor_id, round_id, business_id on discovery.investor_interactions
  for each row execute function core.enforce_same_customer_links('contact_id', 'core.party_contacts', 'investor_id', 'discovery.investors', 'round_id', 'discovery.funding_rounds');
create trigger same_customer_links before insert or update of contact_id, investor_id, round_id, business_id on discovery.investor_outreach
  for each row execute function core.enforce_same_customer_links('contact_id', 'core.party_contacts', 'investor_id', 'discovery.investors', 'round_id', 'discovery.funding_rounds');
create trigger same_customer_links before insert or update of investor_id, business_id on discovery.investor_research
  for each row execute function core.enforce_same_customer_links('investor_id', 'discovery.investors');
create trigger same_customer_links before insert or update of pipeline_id, business_id on discovery.investor_stage_history
  for each row execute function core.enforce_same_customer_links('pipeline_id', 'discovery.investor_pipeline');
create trigger same_customer_links before insert or update of party_id, business_id on discovery.investors
  for each row execute function core.enforce_same_customer_links('party_id', 'core.parties');
create trigger same_customer_links before insert or update of attachment_id, campaign_id, content_id, offering_id, business_id on discovery.marketing_assets
  for each row execute function core.enforce_same_customer_links('attachment_id', 'core.attachments', 'campaign_id', 'discovery.marketing_campaigns', 'content_id', 'discovery.marketing_content', 'offering_id', 'discovery.products');
create trigger same_customer_links before insert or update of campaign_id, business_id on discovery.marketing_attributions
  for each row execute function core.enforce_same_customer_links('campaign_id', 'discovery.marketing_campaigns');
create trigger same_customer_links before insert or update of campaign_id, business_id on discovery.marketing_campaign_metrics
  for each row execute function core.enforce_same_customer_links('campaign_id', 'discovery.marketing_campaigns');
create trigger same_customer_workspace_links before insert or update of icp_profile_id, business_id on discovery.marketing_campaigns
  for each row execute function discovery.enforce_same_customer_links('icp_profile_id', 'discovery.icp_profiles');
create trigger same_customer_links before insert or update of offering_id, business_id on discovery.marketing_campaigns
  for each row execute function core.enforce_same_customer_links('offering_id', 'discovery.products');
create trigger same_customer_links before insert or update of campaign_id, offering_id, published_version_id, business_id on discovery.marketing_content
  for each row execute function core.enforce_same_customer_links('campaign_id', 'discovery.marketing_campaigns', 'offering_id', 'discovery.products', 'published_version_id', 'discovery.marketing_content_versions');
create trigger same_customer_links before insert or update of content_id, business_id on discovery.marketing_content_versions
  for each row execute function core.enforce_same_customer_links('content_id', 'discovery.marketing_content');
create trigger same_customer_links before insert or update of offering_id, supersedes_id, business_id on discovery.marketing_strategies
  for each row execute function core.enforce_same_customer_links('offering_id', 'discovery.products', 'supersedes_id', 'discovery.marketing_strategies');
create trigger same_customer_links before insert or update of contact_id, conversation_id, prospect_id, workspace_id on discovery.messages
  for each row execute function discovery.enforce_same_customer_links('contact_id', 'discovery.contacts', 'conversation_id', 'discovery.conversations', 'prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.negative_signals
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of icp_id, workspace_id on discovery.offering_feedback
  for each row execute function discovery.enforce_same_customer_links('icp_id', 'discovery.icp_profiles');
create trigger same_customer_links before insert or update of discovery_definition_id, prospect_id, signal_correlation_id, workspace_id on discovery.opportunities
  for each row execute function discovery.enforce_same_customer_links('discovery_definition_id', 'discovery.discovery_definitions', 'prospect_id', 'discovery.prospects', 'signal_correlation_id', 'discovery.signal_correlations');
create trigger same_customer_links before insert or update of contact_id, prospect_id, workspace_id on discovery.outreach_strategies
  for each row execute function discovery.enforce_same_customer_links('contact_id', 'discovery.contacts', 'prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of ai_run_id, workspace_id on discovery.outreach_templates
  for each row execute function discovery.enforce_same_customer_links('ai_run_id', 'discovery.ai_runs');
create trigger same_customer_links before insert or update of run_id, workspace_id on discovery.pipeline_stage_runs
  for each row execute function discovery.enforce_same_customer_links('run_id', 'discovery.pipeline_runs');
create trigger same_customer_links before insert or update of last_ai_run_id, workspace_id on discovery.pipeline_stages
  for each row execute function discovery.enforce_same_customer_links('last_ai_run_id', 'discovery.ai_runs');
create trigger same_customer_links before insert or update of linked_item_id, business_id on discovery.products
  for each row execute function core.enforce_same_customer_links('linked_item_id', 'core.items');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.prospect_feedback
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of ai_run_id, prospect_id, workspace_id on discovery.prospect_research
  for each row execute function discovery.enforce_same_customer_links('ai_run_id', 'discovery.ai_runs', 'prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.prospect_scores
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of party_id, workspace_id on discovery.prospects
  for each row execute function discovery.enforce_same_customer_links('party_id', 'core.parties');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.research_briefs
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.signal_correlations
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.signals
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of prospect_id, workspace_id on discovery.watchlist_entries
  for each row execute function discovery.enforce_same_customer_links('prospect_id', 'discovery.prospects');
create trigger same_customer_links before insert or update of revisit_of_job_id, business_id on fsm.jobs
  for each row execute function core.enforce_same_customer_links('revisit_of_job_id', 'fsm.jobs');
create trigger same_customer_links before insert or update of rule_id, business_id on gst.bank_transactions
  for each row execute function core.enforce_same_customer_links('rule_id', 'gst.bank_rules');
create trigger same_customer_links before insert or update of registration_id, business_id on gst.compliance_profiles
  for each row execute function core.enforce_same_customer_links('registration_id', 'gst.tax_registrations');
create trigger same_customer_links before insert or update of statement_id, business_id on gst.gstr2b_documents
  for each row execute function core.enforce_same_customer_links('statement_id', 'gst.gstr2b_statements');
create trigger same_customer_links before insert or update of period_id, reversal_of_entry_id, source_document_id, source_event_id, business_id on gst.journal_entries
  for each row execute function core.enforce_same_customer_links('period_id', 'gst.accounting_periods', 'reversal_of_entry_id', 'gst.journal_entries', 'source_document_id', 'core.documents', 'source_event_id', 'core.domain_events');
create trigger same_customer_links before insert or update of item_id, party_id, business_id on gst.journal_lines
  for each row execute function core.enforce_same_customer_links('item_id', 'core.items', 'party_id', 'core.parties');
