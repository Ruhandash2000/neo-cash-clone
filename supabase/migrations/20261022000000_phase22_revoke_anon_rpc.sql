-- =============================================================================
-- Neo Cash AI — Phase 22: Revoke Anon RPC Access
-- =============================================================================

-- By default, PostgreSQL grants EXECUTE on functions to PUBLIC.
-- We must revoke this and only grant it to authenticated users for sensitive RPCs.

REVOKE EXECUTE ON FUNCTION public.activate_institution(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_staff_invitation(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_staff_invitation() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.check_pending_staff_invitation() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forward_partial_to_head(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.head_approve_partial(uuid, numeric, date, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_admission_request(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_review_admission(uuid, public.admission_status_type) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.activate_institution(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_staff_invitation(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_staff_invitation() TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_pending_staff_invitation() TO authenticated;
GRANT EXECUTE ON FUNCTION public.forward_partial_to_head(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.head_approve_partial(uuid, numeric, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_admission_request(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_admission(uuid, public.admission_status_type) TO authenticated;

-- Drop legacy signature from Phase 1 to prevent ambiguity
DROP FUNCTION IF EXISTS public.head_approve_partial(uuid, text, numeric, date, text);
