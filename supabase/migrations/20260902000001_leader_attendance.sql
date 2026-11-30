/*
# Leader attendance type + dates on camp assignments

Each assignment now records HOW the leader attends: full_camp, weekender or partial,
plus the dates. Full camp = the camp's own dates (filled automatically). Weekender and
partial require typed dates that must sit inside the camp's date range.
Existing assignments are backfilled as full_camp with the camp's dates.
*/

ALTER TABLE leader_camp_assignments
  ADD COLUMN IF NOT EXISTS attendance_type text NOT NULL DEFAULT 'full_camp',
  ADD COLUMN IF NOT EXISTS attendance_start date,
  ADD COLUMN IF NOT EXISTS attendance_end date;

ALTER TABLE leader_camp_assignments DROP CONSTRAINT IF EXISTS lca_attendance_type_check;
ALTER TABLE leader_camp_assignments
  ADD CONSTRAINT lca_attendance_type_check CHECK (attendance_type IN ('full_camp', 'weekender', 'partial'));

UPDATE leader_camp_assignments a
   SET attendance_start = c.date_start, attendance_end = c.date_end
  FROM camps c
 WHERE a.camp_id = c.id AND a.attendance_start IS NULL;

DROP FUNCTION IF EXISTS public.assign_leader_to_camp(uuid, uuid);

CREATE OR REPLACE FUNCTION public.assign_leader_to_camp(
  p_leader_id uuid,
  p_camp_id uuid,
  p_attendance_type text,
  p_start date DEFAULT NULL,
  p_end date DEFAULT NULL
)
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
  v_camp_start date;
  v_camp_end date;
  v_profile text;
  v_count integer;
  v_s date;
  v_e date;
  v_row leader_camp_assignments;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF NOT (public.has_leader_pool_access()
          OR (public.is_camp_director() AND public.current_director_camp_id() = p_camp_id)) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT c.season_id, s.status, ct.name || ' · ' || initcap(s.type::text) || ' ' || s.year::text, c.date_start::date, c.date_end::date
    INTO v_season, v_season_status, v_label, v_camp_start, v_camp_end
  FROM camps c
  JOIN seasons s ON s.id = c.season_id
  JOIN camp_types ct ON ct.id = c.camp_type_id
  WHERE c.id = p_camp_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'CAMP_NOT_FOUND'; END IF;
  IF v_season_status = 'closed' THEN RAISE EXCEPTION 'SEASON_CLOSED'; END IF;

  IF p_attendance_type IS NULL OR p_attendance_type NOT IN ('full_camp', 'weekender', 'partial') THEN
    RAISE EXCEPTION 'INVALID_ATTENDANCE';
  END IF;
  IF p_attendance_type = 'full_camp' THEN
    v_s := v_camp_start; v_e := v_camp_end;
  ELSE
    IF p_start IS NULL OR p_end IS NULL OR p_end < p_start THEN RAISE EXCEPTION 'INVALID_DATES'; END IF;
    IF p_start < v_camp_start OR p_end > v_camp_end THEN RAISE EXCEPTION 'DATES_OUT_OF_RANGE'; END IF;
    v_s := p_start; v_e := p_end;
  END IF;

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

  INSERT INTO leader_camp_assignments (leader_id, camp_id, season_id, camp_label, assigned_by, assigned_by_name, attendance_type, attendance_start, attendance_end)
  VALUES (p_leader_id, p_camp_id, v_season, v_label, v_actor, v_actor_name, p_attendance_type, v_s, v_e)
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_leader_to_camp(uuid, uuid, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_leader_to_camp(uuid, uuid, text, date, date) TO authenticated;
