CREATE TABLE public.crm_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  message text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  sent_count integer NOT NULL DEFAULT 0,
  blocked_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  eligible_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'sending',
  sent_by_admin text
);

ALTER TABLE public.crm_announcements
  ADD CONSTRAINT crm_announcements_message_length CHECK (char_length(message) BETWEEN 1 AND 1000),
  ADD CONSTRAINT crm_announcements_counts_nonnegative CHECK (
    sent_count >= 0 AND blocked_count >= 0 AND failed_count >= 0 AND eligible_count >= 0
  ),
  ADD CONSTRAINT crm_announcements_status_valid CHECK (status IN ('sending', 'sent', 'failed'));

GRANT SELECT ON public.crm_announcements TO authenticated;
GRANT ALL ON public.crm_announcements TO service_role;

ALTER TABLE public.crm_announcements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owner reads announcement history"
ON public.crm_announcements
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE OR REPLACE FUNCTION public.begin_crm_announcement(_request_id uuid, _message text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  existing public.crm_announcements%ROWTYPE;
  last_sent timestamptz;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED');
  END IF;

  PERFORM pg_advisory_xact_lock(19860427);

  SELECT * INTO existing
  FROM public.crm_announcements
  WHERE request_id = _request_id;

  IF FOUND THEN
    IF existing.message <> _message THEN
      RETURN jsonb_build_object('ok', false, 'code', 'MESSAGE_CHANGED');
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'status', existing.status,
      'sent_at', existing.sent_at,
      'eligible_count', existing.eligible_count,
      'sent_count', existing.sent_count,
      'blocked_count', existing.blocked_count,
      'failed_count', existing.failed_count
    );
  END IF;

  SELECT value::timestamptz INTO last_sent
  FROM public.settings
  WHERE key = 'last_announcement_sent';

  IF last_sent IS NOT NULL AND last_sent > now() - interval '24 hours' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ANNOUNCEMENT_RATE_LIMIT',
      'next_available_at', last_sent + interval '24 hours'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.crm_announcements
    WHERE status = 'sending' AND sent_at > now() - interval '15 minutes'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REQUEST_IN_PROGRESS');
  END IF;

  INSERT INTO public.crm_announcements (request_id, message, sent_by_admin)
  VALUES (_request_id, _message, auth.uid()::text)
  RETURNING * INTO existing;

  RETURN jsonb_build_object(
    'ok', true,
    'status', existing.status,
    'sent_at', existing.sent_at,
    'eligible_count', 0,
    'sent_count', 0,
    'blocked_count', 0,
    'failed_count', 0
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_crm_announcement(
  _request_id uuid,
  _eligible_count integer,
  _sent_count integer,
  _blocked_count integer,
  _failed_count integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  completed public.crm_announcements%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED');
  END IF;
  IF _eligible_count < 0 OR _sent_count < 0 OR _blocked_count < 0 OR _failed_count < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_COUNTS');
  END IF;

  PERFORM pg_advisory_xact_lock(19860427);

  UPDATE public.crm_announcements
  SET status = 'sent',
      eligible_count = _eligible_count,
      sent_count = _sent_count,
      blocked_count = _blocked_count,
      failed_count = _failed_count
  WHERE request_id = _request_id
  RETURNING * INTO completed;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  INSERT INTO public.settings (key, value, updated_at)
  VALUES ('last_announcement_sent', completed.sent_at::text, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object(
    'ok', true,
    'status', completed.status,
    'sent_at', completed.sent_at,
    'eligible_count', completed.eligible_count,
    'sent_count', completed.sent_count,
    'blocked_count', completed.blocked_count,
    'failed_count', completed.failed_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_crm_announcement(_request_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  changed boolean;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RETURN false;
  END IF;

  UPDATE public.crm_announcements
  SET status = 'failed'
  WHERE request_id = _request_id AND status = 'sending';

  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END;
$$;

REVOKE ALL ON FUNCTION public.begin_crm_announcement(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_crm_announcement(uuid, integer, integer, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fail_crm_announcement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.begin_crm_announcement(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_crm_announcement(uuid, integer, integer, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fail_crm_announcement(uuid) TO authenticated;
