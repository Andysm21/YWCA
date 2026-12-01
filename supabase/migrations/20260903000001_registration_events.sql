/*
# Registration history (events)

## Summary
One row per thing that happens to a registration: registered, payment submitted,
moved to the waitlist (with the position), waitlist position changes, promoted,
confirmed, refunded. Written by a database trigger on `registrations`, so every
path (guest routes, staff routes, manual SQL) is captured with the exact time and
nothing in the app code can forget to log it.

actor_id = auth.uid() of whoever made the change (null when the server acted for a
guest or the system, e.g. auto-waitlist). Confirmed/refunded fall back to the
confirmed_by / refunded_by columns.

## Access
Staff (is_admin()) can SELECT. Nobody can write directly; only the trigger does.

## Backfill
Existing registrations get "registered", and promoted/confirmed/refunded events from
their existing timestamp columns, plus "payment submitted" from the first uploaded
document. Past waitlist moves were never recorded, so a currently waitlisted
registration gets one approximate "waitlisted" event. All backfilled rows carry
metadata.backfilled = true.
*/

CREATE TABLE IF NOT EXISTS registration_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  from_status text,
  to_status text,
  waitlist_position int,
  previous_position int,
  actor_id uuid,
  metadata jsonb
);

CREATE INDEX IF NOT EXISTS idx_registration_events_reg ON registration_events(registration_id, occurred_at);

ALTER TABLE registration_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_select_registration_events" ON registration_events;
CREATE POLICY "staff_select_registration_events"
ON registration_events FOR SELECT
TO authenticated
USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.log_registration_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  kind text;
  who uuid := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO registration_events (registration_id, event_type, occurred_at, to_status, waitlist_position, actor_id)
    VALUES (NEW.id, 'registered', NEW.created_at, NEW.status::text, NEW.waitlist_position, who);
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    kind := CASE
      WHEN NEW.status::text = 'waitlisted' THEN 'waitlisted'
      WHEN OLD.status::text = 'waitlisted' AND NEW.status::text = 'pending_payment' THEN 'promoted'
      WHEN NEW.status::text = 'payment_submitted' THEN 'payment_submitted'
      WHEN NEW.status::text = 'confirmed' THEN 'confirmed'
      WHEN NEW.status::text = 'refunded' THEN 'refunded'
      ELSE 'status_changed'
    END;
    IF kind = 'confirmed' THEN who := COALESCE(who, NEW.confirmed_by); END IF;
    IF kind = 'refunded' THEN who := COALESCE(who, NEW.refunded_by); END IF;
    INSERT INTO registration_events (registration_id, event_type, from_status, to_status, waitlist_position, previous_position, actor_id)
    VALUES (NEW.id, kind, OLD.status::text, NEW.status::text, NEW.waitlist_position, OLD.waitlist_position, who);
  ELSIF NEW.status::text = 'waitlisted' AND NEW.waitlist_position IS DISTINCT FROM OLD.waitlist_position THEN
    INSERT INTO registration_events (registration_id, event_type, from_status, to_status, waitlist_position, previous_position, actor_id)
    VALUES (NEW.id, 'position_changed', OLD.status::text, NEW.status::text, NEW.waitlist_position, OLD.waitlist_position, who);
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS registrations_log_event ON registrations;
CREATE TRIGGER registrations_log_event
  AFTER INSERT OR UPDATE ON registrations
  FOR EACH ROW EXECUTE FUNCTION public.log_registration_event();

-- Backfill (only registrations that have no events yet, so re-running is safe)
INSERT INTO registration_events (registration_id, event_type, occurred_at, to_status, metadata)
SELECT r.id, 'registered', r.created_at, 'pending_payment', '{"backfilled": true}'::jsonb
FROM registrations r
WHERE NOT EXISTS (SELECT 1 FROM registration_events e WHERE e.registration_id = r.id);

INSERT INTO registration_events (registration_id, event_type, occurred_at, from_status, to_status, metadata)
SELECT r.id, 'waitlisted', r.updated_at, 'pending_payment', 'waitlisted', '{"backfilled": true, "approximate": true}'::jsonb
FROM registrations r
WHERE r.status::text = 'waitlisted'
  AND NOT EXISTS (SELECT 1 FROM registration_events e WHERE e.registration_id = r.id AND e.event_type = 'waitlisted');

INSERT INTO registration_events (registration_id, event_type, occurred_at, from_status, to_status, actor_id, metadata)
SELECT r.id, 'promoted', r.promoted_from_waitlist_at, 'waitlisted', 'pending_payment', NULL, '{"backfilled": true}'::jsonb
FROM registrations r
WHERE r.promoted_from_waitlist_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM registration_events e WHERE e.registration_id = r.id AND e.event_type = 'promoted');

INSERT INTO registration_events (registration_id, event_type, occurred_at, to_status, metadata)
SELECT r.id, 'payment_submitted', d.first_at, 'payment_submitted', '{"backfilled": true}'::jsonb
FROM registrations r
JOIN (SELECT registration_id, MIN(uploaded_at) AS first_at FROM registration_documents GROUP BY registration_id) d ON d.registration_id = r.id
WHERE NOT EXISTS (SELECT 1 FROM registration_events e WHERE e.registration_id = r.id AND e.event_type = 'payment_submitted');

INSERT INTO registration_events (registration_id, event_type, occurred_at, from_status, to_status, actor_id, metadata)
SELECT r.id, 'confirmed', r.confirmed_at, 'payment_submitted', 'confirmed', r.confirmed_by, '{"backfilled": true}'::jsonb
FROM registrations r
WHERE r.confirmed_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM registration_events e WHERE e.registration_id = r.id AND e.event_type = 'confirmed');

INSERT INTO registration_events (registration_id, event_type, occurred_at, to_status, actor_id, metadata)
SELECT r.id, 'refunded', r.refunded_at, 'refunded', r.refunded_by, jsonb_build_object('backfilled', true, 'reason', r.refund_reason)
FROM registrations r
WHERE r.refunded_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM registration_events e WHERE e.registration_id = r.id AND e.event_type = 'refunded');
