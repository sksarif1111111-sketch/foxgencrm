CREATE OR REPLACE FUNCTION public.begin_crm_announcement(_request_id uuid, _message text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  existing public.crm_announcements%ROWTYPE;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED');
  END IF;
  IF _request_id IS NULL OR _message IS NULL OR char_length(btrim(_message)) NOT BETWEEN 1 AND 3500 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MESSAGE');
  END IF;

  PERFORM pg_advisory_xact_lock(19860427);
  SELECT * INTO existing FROM public.crm_announcements WHERE request_id = _request_id;
  IF FOUND THEN
    IF existing.message <> _message THEN
      RETURN jsonb_build_object('ok', false, 'code', 'MESSAGE_CHANGED');
    END IF;
    RETURN jsonb_build_object(
      'ok', true, 'status', existing.status, 'sent_at', existing.sent_at,
      'eligible_count', existing.eligible_count, 'sent_count', existing.sent_count,
      'blocked_count', existing.blocked_count, 'failed_count', existing.failed_count
    );
  END IF;

  INSERT INTO public.crm_announcements (request_id, message, sent_by_admin)
  VALUES (_request_id, _message, auth.uid()::text) RETURNING * INTO existing;
  RETURN jsonb_build_object(
    'ok', true, 'status', existing.status, 'sent_at', existing.sent_at,
    'eligible_count', 0, 'sent_count', 0, 'blocked_count', 0, 'failed_count', 0
  );
END;
$$;
REVOKE ALL ON FUNCTION public.begin_crm_announcement(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.begin_crm_announcement(uuid, text) TO authenticated;
COMMENT ON FUNCTION public.begin_crm_announcement(uuid, text) IS 'Owner-only idempotent announcement claim supporting up to 3500 characters, without cooldown or cross-request waiting period. Store owns 24/7 background delivery pacing.';