-- =============================================================================
-- Neo Cash AI Phase 42: Harden donate_to_welfare RPC for atomic wallet deduction
-- Deducts directly from wallets.available_balance (and wallet_balance).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.donate_to_welfare(
  p_amount  numeric,
  p_message text DEFAULT NULL
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_institution text;
  v_wallet      record;
  v_new_balance numeric;
  v_points      integer;
  v_ref_id      text;
  v_receipt     text;
  v_txn_id      uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_amount IS NULL OR p_amount < 10 OR p_amount > 100000 THEN
    RAISE EXCEPTION 'Donation amount must be between ৳10 and ৳100,000.';
  END IF;

  SELECT institution_id INTO v_institution
  FROM public.profiles
  WHERE id = auth.uid();

  IF v_institution IS NULL OR btrim(v_institution) = '' THEN
    RAISE EXCEPTION 'Student institution profile not found.';
  END IF;

  -- Lock the student's wallet row for atomic balance check and deduction
  SELECT id, available_balance, wallet_balance
  INTO v_wallet
  FROM public.wallets
  WHERE user_id = auth.uid() AND institution_id = v_institution
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT id, available_balance, wallet_balance
    INTO v_wallet
    FROM public.wallets
    WHERE user_id = auth.uid()
    ORDER BY updated_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF NOT FOUND OR COALESCE(v_wallet.available_balance, 0) < p_amount THEN
    RAISE EXCEPTION 'Insufficient wallet balance. Please top up your wallet first.';
  END IF;

  UPDATE public.wallets
  SET
    available_balance = available_balance - p_amount,
    wallet_balance    = GREATEST(0, wallet_balance - p_amount),
    updated_at        = now()
  WHERE id = v_wallet.id
  RETURNING available_balance INTO v_new_balance;

  v_points  := floor(p_amount / 100)::integer;
  v_ref_id  := 'DON-' || upper(left(gen_random_uuid()::text, 8));
  v_receipt := 'RC-D-' || to_char(now(), 'YYYYMMDD') || '-' || substr(md5(random()::text), 1, 6);

  INSERT INTO public.transactions (
    user_id, institution_id, title, amount, kind, status, type,
    payment_method, reference_id, receipt_number
  ) VALUES (
    auth.uid(), v_institution, 'Student Welfare Donation', p_amount,
    'donation', 'completed', 'donation',
    'Available Balance', v_ref_id, v_receipt
  ) RETURNING id INTO v_txn_id;

  INSERT INTO public.donations (
    user_id, institution_id, amount, points_awarded, message, transaction_id
  ) VALUES (
    auth.uid(), v_institution, p_amount, v_points, p_message, v_txn_id
  );

  INSERT INTO public.receipts (
    transaction_id, user_id, receipt_number, amount_bdt, receipt_type
  ) VALUES (
    v_txn_id, auth.uid(), v_receipt, p_amount, 'donation'
  );

  INSERT INTO public.notifications (
    user_id, title, body, type, event_type, category, icon, is_read, entity_type, entity_id
  ) VALUES (
    auth.uid(),
    'Welfare Contribution Received ❤️',
    '৳' || p_amount::text || ' donated from your wallet. +' || v_points || ' Impact Points awarded!',
    'payment_success', 'donation_completed', 'payment', '❤️', false, 'transaction', v_txn_id
  );

  RETURN jsonb_build_object(
    'points_awarded', v_points,
    'receipt', v_receipt,
    'transaction_id', v_txn_id,
    'new_available_balance', v_new_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.donate_to_welfare(numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.donate_to_welfare(numeric, text) TO authenticated;
