/*
# Leaders Pool & Camp Directors — step 2 of 2

Run AFTER 20260901000001_camp_director_role.sql (which must already be committed).

## What this creates
- camps.required_leaders (target leader count per camp, not a hard cap)
- leaders, leader_internal_notes, leader_specialties, leader_specialty_assignments
- leader_camp_assignments (history is never deleted; removals are status changes)
- leader_pool_permissions (which Admins may use the pool; Super Admin implicit)
- camp_directors (one active Director per camp, one active camp per Director)
- helper functions: has_leader_pool_access(), is_camp_director(), current_director_camp_id()
- transactional RPCs: assign_leader_to_camp(), remove_leader_assignment()
- read-only aggregate RPCs: leader_assignment_counts(), leader_experience_stats()
- audit_log / users FKs relaxed so deleting a temporary Director auth account
  (season closure) never breaks history
- private storage bucket `leader-photos` (no storage policies: server-only access)

## Security model
- Every new table has RLS enabled.
- Leaders are readable by pool managers and Camp Directors (active profiles only).
- internal_notes live in their own table so Directors can never read them.
- Assignments are written ONLY through the SECURITY DEFINER RPCs (no INSERT/UPDATE
  policies exist), which verify the actor, lock the leader row, and enforce the
  max-2-per-season rule atomically.
- Directors can read only THEIR camp's assignment rows. Cross-camp availability is
  exposed as counts only, via leader_assignment_counts().

## Rollback (only if nothing depends on it yet)
DROP the new tables/functions in reverse order; ALTER TABLE camps DROP COLUMN required_leaders;
the audit_log/users FK relaxations are safe to leave.
*/

-- ---------------------------------------------------------------------------
-- 0. Keep history when a staff auth account is deleted (season closure cleanup)
-- ---------------------------------------------------------------------------
ALTER TABLE audit_log ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_name text;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.conname, c.conrelid::regclass AS tbl
    FROM pg_constraint c
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.users'::regclass
      AND c.conrelid IN ('public.audit_log'::regclass, 'public.users'::regclass)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE audit_log ADD CONSTRAINT audit_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD CONSTRAINT users_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- 1. Camp leader target
-- ---------------------------------------------------------------------------
ALTER TABLE camps ADD COLUMN IF NOT EXISTS required_leaders integer NOT NULL DEFAULT 0 CHECK (required_leaders >= 0);

-- ---------------------------------------------------------------------------
-- 2. Phone normalisation (duplicate detection, never a hard uniqueness rule)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_phone(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN d = '' THEN ''
    WHEN d LIKE '00%' THEN substr(d, 3)
    WHEN d LIKE '0%' AND length(d) = 11 THEN '2' || d          -- Egyptian mobile 01xxxxxxxxx -> 201xxxxxxxxx
    ELSE d
  END
  FROM (SELECT regexp_replace(coalesce(p, ''), '\D', '', 'g') AS d) s;
$$;

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS leader_number_seq START 1;

CREATE TABLE IF NOT EXISTS leaders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leader_number text UNIQUE NOT NULL DEFAULT ('L-' || lpad(nextval('leader_number_seq')::text, 4, '0')),
  full_name text NOT NULL,
  photo_path text,
  phone text NOT NULL,
  normalized_phone text NOT NULL DEFAULT '',
  gender text NOT NULL CHECK (gender IN ('female', 'male')),
  date_of_birth date NOT NULL,
  city text,
  country text NOT NULL,
  location_status text NOT NULL CHECK (location_status IN ('egypt', 'abroad')),
  current_status text CHECK (current_status IN ('studying', 'working', 'both')),
  university text,
  faculty text,
  major text,
  employer text,
  job_title text,
  additional_details text,
  profile_status text NOT NULL DEFAULT 'active' CHECK (profile_status IN ('active', 'inactive', 'archived')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_leaders_status ON leaders(profile_status);
CREATE INDEX IF NOT EXISTS idx_leaders_norm_phone ON leaders(normalized_phone);
CREATE INDEX IF NOT EXISTS idx_leaders_name ON leaders(lower(full_name));

CREATE OR REPLACE FUNCTION public.leaders_before_write()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.normalized_phone := public.normalize_phone(NEW.phone);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_leaders_before_write ON leaders;
CREATE TRIGGER trg_leaders_before_write BEFORE INSERT OR UPDATE ON leaders
  FOR EACH ROW EXECUTE FUNCTION public.leaders_before_write();

-- Internal notes in their own table so Camp Directors can never read them.
CREATE TABLE IF NOT EXISTS leader_internal_notes (
  leader_id uuid PRIMARY KEY REFERENCES leaders(id) ON DELETE CASCADE,
  notes text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS leader_specialties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  color text NOT NULL DEFAULT '#e8622c',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_leader_specialties_name ON leader_specialties(lower(name));
DROP TRIGGER IF EXISTS trg_leader_specialties_updated ON leader_specialties;
CREATE TRIGGER trg_leader_specialties_updated BEFORE UPDATE ON leader_specialties
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS leader_specialty_assignments (
  leader_id uuid NOT NULL REFERENCES leaders(id) ON DELETE CASCADE,
  specialty_id uuid NOT NULL REFERENCES leader_specialties(id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (leader_id, specialty_id)
);
CREATE INDEX IF NOT EXISTS idx_lsa_specialty ON leader_specialty_assignments(specialty_id);

CREATE TABLE IF NOT EXISTS leader_camp_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leader_id uuid NOT NULL REFERENCES leaders(id) ON DELETE RESTRICT,
  camp_id uuid REFERENCES camps(id) ON DELETE SET NULL,
  season_id uuid NOT NULL REFERENCES seasons(id) ON DELETE RESTRICT,
  camp_label text,                       -- snapshot "Kids Camp · Summer 2026" so history survives camp deletion
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_by_name text,                 -- identity snapshot (account may be deleted later)
  assigned_at timestamptz NOT NULL DEFAULT now(),
  removed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  removed_by_name text,
  removed_at timestamptz,
  removal_reason text
);
CREATE INDEX IF NOT EXISTS idx_lca_leader_season ON leader_camp_assignments(leader_id, season_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_lca_camp ON leader_camp_assignments(camp_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lca_active_leader_camp ON leader_camp_assignments(leader_id, camp_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS leader_pool_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  granted_by_name text,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  is_active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lpp_active_staff ON leader_pool_permissions(staff_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS camp_directors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid REFERENCES users(id) ON DELETE SET NULL,
  camp_id uuid REFERENCES camps(id) ON DELETE SET NULL,
  director_name text NOT NULL,           -- identity snapshots survive account deletion
  director_email text NOT NULL,
  camp_label text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoke_reason text,
  cleanup_pending boolean NOT NULL DEFAULT false,   -- auth account still has to be deleted (season closure)
  cleanup_error text,
  account_deleted_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_camp_directors_active_camp ON camp_directors(camp_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_camp_directors_active_staff ON camp_directors(staff_id) WHERE status = 'active' AND staff_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Helper functions (SECURITY DEFINER, fixed search_path, facts about the caller only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_camp_director()
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE AS $$
  SELECT public.current_staff_role() = 'camp_director';
$$;

CREATE OR REPLACE FUNCTION public.current_director_camp_id()
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE AS $$
  SELECT camp_id FROM camp_directors
  WHERE staff_id = auth.uid() AND status = 'active' AND public.current_staff_role() = 'camp_director'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_leader_pool_access()
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE AS $$
  SELECT CASE public.current_staff_role()
    WHEN 'super_admin' THEN true
    WHEN 'admin' THEN EXISTS (SELECT 1 FROM leader_pool_permissions WHERE staff_id = auth.uid() AND is_active)
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.is_camp_director() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_director_camp_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_leader_pool_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_camp_director() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_director_camp_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_leader_pool_access() TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE leaders ENABLE ROW LEVEL SECURITY;
ALTER TABLE leader_internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE leader_specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE leader_specialty_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE leader_camp_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE leader_pool_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_directors ENABLE ROW LEVEL SECURITY;

-- leaders: managers full (no DELETE policy at all: leaders are archived, never deleted);
-- directors read ACTIVE profiles only.
DROP POLICY IF EXISTS leaders_manager_select ON leaders;
CREATE POLICY leaders_manager_select ON leaders FOR SELECT TO authenticated
  USING (public.has_leader_pool_access());
DROP POLICY IF EXISTS leaders_director_select ON leaders;
CREATE POLICY leaders_director_select ON leaders FOR SELECT TO authenticated
  USING (public.is_camp_director() AND profile_status = 'active');
DROP POLICY IF EXISTS leaders_manager_insert ON leaders;
CREATE POLICY leaders_manager_insert ON leaders FOR INSERT TO authenticated
  WITH CHECK (public.has_leader_pool_access());
DROP POLICY IF EXISTS leaders_manager_update ON leaders;
CREATE POLICY leaders_manager_update ON leaders FOR UPDATE TO authenticated
  USING (public.has_leader_pool_access()) WITH CHECK (public.has_leader_pool_access());

DROP POLICY IF EXISTS lin_manager_all ON leader_internal_notes;
CREATE POLICY lin_manager_all ON leader_internal_notes FOR ALL TO authenticated
  USING (public.has_leader_pool_access()) WITH CHECK (public.has_leader_pool_access());

DROP POLICY IF EXISTS ls_read ON leader_specialties;
CREATE POLICY ls_read ON leader_specialties FOR SELECT TO authenticated
  USING (public.has_leader_pool_access() OR public.is_camp_director());
DROP POLICY IF EXISTS ls_manager_write ON leader_specialties;
CREATE POLICY ls_manager_write ON leader_specialties FOR ALL TO authenticated
  USING (public.has_leader_pool_access()) WITH CHECK (public.has_leader_pool_access());

DROP POLICY IF EXISTS lsa_read ON leader_specialty_assignments;
CREATE POLICY lsa_read ON leader_specialty_assignments FOR SELECT TO authenticated
  USING (public.has_leader_pool_access() OR public.is_camp_director());
DROP POLICY IF EXISTS lsa_manager_write ON leader_specialty_assignments;
CREATE POLICY lsa_manager_write ON leader_specialty_assignments FOR ALL TO authenticated
  USING (public.has_leader_pool_access()) WITH CHECK (public.has_leader_pool_access());

-- assignments: READ only via RLS (writes go through the RPCs below).
DROP POLICY IF EXISTS lca_manager_select ON leader_camp_assignments;
CREATE POLICY lca_manager_select ON leader_camp_assignments FOR SELECT TO authenticated
  USING (public.has_leader_pool_access());
DROP POLICY IF EXISTS lca_director_select ON leader_camp_assignments;
CREATE POLICY lca_director_select ON leader_camp_assignments FOR SELECT TO authenticated
  USING (public.is_camp_director() AND camp_id = public.current_director_camp_id());

-- permissions: Super Admin manages; an Admin can see only their own row.
DROP POLICY IF EXISTS lpp_super_all ON leader_pool_permissions;
CREATE POLICY lpp_super_all ON leader_pool_permissions FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS lpp_own_select ON leader_pool_permissions;
CREATE POLICY lpp_own_select ON leader_pool_permissions FOR SELECT TO authenticated
  USING (staff_id = auth.uid());

-- camp directors: Super Admin manages; a Director can read only their own row.
DROP POLICY IF EXISTS cd_super_all ON camp_directors;
CREATE POLICY cd_super_all ON camp_directors FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS cd_own_select ON camp_directors;
CREATE POLICY cd_own_select ON camp_directors FOR SELECT TO authenticated
  USING (staff_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 6. Transactional assignment RPCs
-- ---------------------------------------------------------------------------
-- Errors are raised as 'CODE' strings the API maps to HTTP statuses:
-- NOT_AUTHENTICATED, FORBIDDEN, CAMP_NOT_FOUND, SEASON_CLOSED, LEADER_NOT_FOUND,
-- LEADER_NOT_ACTIVE, ALREADY_ASSIGNED, LEADER_FULLY_BOOKED, ASSIGNMENT_NOT_FOUND, ALREADY_REMOVED
CREATE OR REPLACE FUNCTION public.assign_leader_to_camp(p_leader_id uuid, p_camp_id uuid)
RETURNS leader_camp_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_season uuid;
  v_season_status season_status;
  v_label text;
  v_profile text;
  v_count integer;
  v_row leader_camp_assignments;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF NOT (public.has_leader_pool_access()
          OR (public.is_camp_director() AND public.current_director_camp_id() = p_camp_id)) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT c.season_id, s.status, ct.name || ' · ' || initcap(s.type::text) || ' ' || s.year::text
    INTO v_season, v_season_status, v_label
  FROM camps c
  JOIN seasons s ON s.id = c.season_id
  JOIN camp_types ct ON ct.id = c.camp_type_id
  WHERE c.id = p_camp_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'CAMP_NOT_FOUND'; END IF;
  IF v_season_status = 'closed' THEN RAISE EXCEPTION 'SEASON_CLOSED'; END IF;

  -- Row lock: two simultaneous assignments of the same leader serialize here,
  -- so the count below can never be stale.
  SELECT profile_status INTO v_profile FROM leaders WHERE id = p_leader_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LEADER_NOT_FOUND'; END IF;
  IF v_profile <> 'active' THEN RAISE EXCEPTION 'LEADER_NOT_ACTIVE'; END IF;

  IF EXISTS (SELECT 1 FROM leader_camp_assignments WHERE leader_id = p_leader_id AND camp_id = p_camp_id AND status = 'active') THEN
    RAISE EXCEPTION 'ALREADY_ASSIGNED';
  END IF;

  SELECT count(*) INTO v_count FROM leader_camp_assignments
  WHERE leader_id = p_leader_id AND season_id = v_season AND status = 'active';
  IF v_count >= 2 THEN RAISE EXCEPTION 'LEADER_FULLY_BOOKED'; END IF;

  SELECT full_name INTO v_actor_name FROM users WHERE id = v_actor;

  INSERT INTO leader_camp_assignments (leader_id, camp_id, season_id, camp_label, assigned_by, assigned_by_name)
  VALUES (p_leader_id, p_camp_id, v_season, v_label, v_actor, v_actor_name)
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_leader_assignment(p_assignment_id uuid, p_reason text DEFAULT NULL)
RETURNS leader_camp_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_a leader_camp_assignments;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT * INTO v_a FROM leader_camp_assignments WHERE id = p_assignment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ASSIGNMENT_NOT_FOUND'; END IF;
  IF NOT (public.has_leader_pool_access()
          OR (public.is_camp_director() AND v_a.camp_id IS NOT NULL AND public.current_director_camp_id() = v_a.camp_id)) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_a.status <> 'active' THEN RAISE EXCEPTION 'ALREADY_REMOVED'; END IF;

  SELECT full_name INTO v_actor_name FROM users WHERE id = v_actor;
  UPDATE leader_camp_assignments
     SET status = 'removed', removed_by = v_actor, removed_by_name = v_actor_name,
         removed_at = now(), removal_reason = nullif(btrim(p_reason), '')
   WHERE id = p_assignment_id
   RETURNING * INTO v_a;
  RETURN v_a;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_leader_to_camp(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_leader_assignment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_leader_to_camp(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_leader_assignment(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Aggregate-only read RPCs (so Directors see availability/experience, never other camps' rosters)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.leader_assignment_counts(p_season_id uuid)
RETURNS TABLE (leader_id uuid, active_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public STABLE AS $$
BEGIN
  IF NOT (public.has_leader_pool_access() OR public.is_camp_director()) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN QUERY
    SELECT a.leader_id, count(*)::integer
    FROM leader_camp_assignments a
    WHERE a.season_id = p_season_id AND a.status = 'active'
    GROUP BY a.leader_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.leader_experience_stats()
RETURNS TABLE (leader_id uuid, total_camps integer, total_seasons integer, last_assigned_at timestamptz, camp_type_names text[], season_ids uuid[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public STABLE AS $$
BEGIN
  IF NOT (public.has_leader_pool_access() OR public.is_camp_director()) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  RETURN QUERY
    SELECT a.leader_id,
           count(*)::integer,
           count(DISTINCT a.season_id)::integer,
           max(a.assigned_at),
           coalesce(array_agg(DISTINCT ct.name) FILTER (WHERE ct.name IS NOT NULL), ARRAY[]::text[]),
           array_agg(DISTINCT a.season_id)
    FROM leader_camp_assignments a
    LEFT JOIN camps c ON c.id = a.camp_id
    LEFT JOIN camp_types ct ON ct.id = c.camp_type_id
    WHERE a.status = 'active'
    GROUP BY a.leader_id;
END;
$$;

REVOKE ALL ON FUNCTION public.leader_assignment_counts(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leader_experience_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leader_assignment_counts(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leader_experience_stats() TO authenticated;

-- ---------------------------------------------------------------------------
-- 8. Seed suggested specialties (editable/archivable; not a fixed list)
-- ---------------------------------------------------------------------------
INSERT INTO leader_specialties (name, color) VALUES
  ('Creative', '#ec4899'), ('Musical', '#8b5cf6'), ('Engineering', '#0ea5e9'),
  ('Camp Games', '#f97316'), ('Sports', '#22c55e'), ('Drama', '#ef4444'),
  ('Arts & Crafts', '#eab308'), ('Photography', '#64748b'), ('Technology', '#06b6d4'),
  ('Leadership', '#e8622c'), ('Spiritual', '#a855f7'), ('First Aid', '#dc2626')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 9. Private bucket for leader photos (no storage policies = no direct client access;
--    the server uploads and serves short-lived signed URLs with the service role)
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('leader-photos', 'leader-photos', false, 4194304, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 10. Camp Directors must be able to write their own audit entries (assign/remove)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS director_insert_own_audit_log ON audit_log;
CREATE POLICY director_insert_own_audit_log ON audit_log FOR INSERT TO authenticated
  WITH CHECK (public.is_camp_director() AND actor_id = auth.uid());
