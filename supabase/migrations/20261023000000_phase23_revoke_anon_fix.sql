-- =============================================================================
-- Neo Cash AI — Phase 23: Revoke Anon RPC Access Fix
-- =============================================================================

-- In Supabase, the `anon` role is explicitly granted EXECUTE privileges on new functions in the `public` schema.
-- Revoking from `PUBLIC` is not enough. We must explicitly revoke from `anon` as well.

REVOKE EXECUTE ON FUNCTION public.activate_institution(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_staff_invitation(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.accept_staff_invitation() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.check_pending_staff_invitation() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forward_partial_to_head(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.head_approve_partial(uuid, numeric, date, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_admission_request(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_review_admission(uuid, public.admission_status_type) FROM PUBLIC, anon;
