-- One WorkOS organization per church, remembered so every later admin joins the
-- same organization instead of creating a second one each time somebody is
-- invited. Nullable: churches provisioned before this keep working, and the
-- next invitation creates their organization once and stores it.
ALTER TABLE churches ADD COLUMN workos_org_id TEXT;
