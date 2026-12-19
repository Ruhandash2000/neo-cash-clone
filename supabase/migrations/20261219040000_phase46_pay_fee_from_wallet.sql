-- =============================================================================
-- Neo Cash AI Phase 46: Direct Wallet Fee Payment (Full & Approved Partial)
-- Hardens public.pay_fee_from_wallet(p_fee_id uuid, p_amount numeric)
-- - Atomic FOR UPDATE locking on fees and wallets rows
-- - Supports BOTH full payment and admin/AI-approved partial installment
-- - Preserves fees.amount on full settlement (matches gateway settlement)
-- - Writes status = 'completed', receipts row, and payment_success notification
-- =============================================================================

CREATE OR REPLACE FUNCTION public.pay_fee_from_wallet(
  p_fee_id uuid,
  p_amount numeric
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_fee          public.fees%ROWTYPE;
  v_wallet       record;
  v_new_balance  numeric;
  v_remaining    numeric;
  v_is_partial   boolean := false;
  v_ref_id       text;
  v_receipt      text;
  v_txn_id       uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  -- Lock the student's fee row
  SELECT * INTO v_fee
  FROM public.fees
  WHERE id = p_fee_id AND user_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fee not found or does not belong to you.';
  END IF;

  IF v_fee.status IN ('paid', 'pending_partial') THEN
    RAISE EXCEPTION 'This fee is not currently payable.';
  END IF;

  IF p_amount > v_fee.amount THEN
    RAISE EXCEPTION 'Payment amount exceeds the unpaid fee balance.';
  END IF;

  -- Allow either the approved partial installment OR full settlement
  IF v_fee.approved_partial_amt IS NOT NULL THEN
    IF p_amount <> v_fee.approved_partial_amt AND p_amount <> v_fee.amount THEN
      RAISE EXCEPTION 'Payment amount must match the approved partial installment or full fee balance.';
    END IF;
  ELSE
    IF p_amount <> v_fee.amount THEN
      RAISE EXCEPTION 'Partial payment requires approval. Please pay the full fee amount or apply for partial payment.';
    END IF;
  END IF;

  -- Lock the student's wallet row (prefer matching institution, fallback to latest wallet)
  SELECT id, available_balance, wallet_balance
  INTO v_wallet
  FROM public.wallets
  WHERE user_id = auth.uid() AND institution_id = v_fee.institution_id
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

  -- Deduct atomically from available_balance and wallet_balance
  UPDATE public.wallets
  SET
    available_balance = available_balance - p_amount,
    wallet_balance    = GREATEST(0, wallet_balance - p_amount),
    updated_at        = now()
  WHERE id = v_wallet.id
  RETURNING available_balance INTO v_new_balance;

  -- Update fee status: keep fees.amount intact on full payment (matches gateway settlement)
  IF p_amount < v_fee.amount THEN
    v_is_partial := true;
    v_remaining  := v_fee.amount - p_amount;
    UPDATE public.fees
    SET
      amount               = v_remaining,
      approved_partial_amt = NULL,
      partial_allowed      = false,
      status               = CASE WHEN due_date < current_date THEN 'overdue' ELSE 'due' END,
      updated_at           = now()
    WHERE id = p_fee_id;
  ELSE
    v_is_partial := false;
    v_remaining  := 0;
    UPDATE public.fees
    SET
      status               = 'paid',
      approved_partial_amt = NULL,
      partial_allowed      = false,
      paid_date            = now(),
      updated_at           = now()
    WHERE id = p_fee_id;
  END IF;

  v_ref_id  := 'NCW-' || upper(left(gen_random_uuid()::text, 8));
  v_receipt := 'RC-F-' || to_char(now(), 'YYYYMMDD') || '-' || substr(md5(random()::text), 1, 6);

  INSERT INTO public.transactions (
    user_id, institution_id, title, amount, kind, status, type,
    reference_id, receipt_number, fee_id, payment_method, gateway_session, occurred_at
  ) VALUES (
    auth.uid(),
    v_fee.institution_id,
    CASE WHEN v_is_partial THEN 'Partial Fee Payment: ' ELSE 'Fee Payment: ' END || v_fee.title,
    p_amount,
    'debit',
    'completed',
    'fee_payment',
    v_ref_id,
    v_receipt,
    p_fee_id,
    'Available Balance',
    NULL,
    now()
  ) RETURNING id INTO v_txn_id;

  INSERT INTO public.receipts (
    transaction_id, user_id, receipt_number, amount_bdt, receipt_type
  ) VALUES (
    v_txn_id, auth.uid(), v_receipt, p_amount, 'fee_payment'
  );

  INSERT INTO public.notifications (
    user_id, title, body, type, event_type, category, icon, is_read, entity_type, entity_id
  ) VALUES (
    auth.uid(),
    CASE WHEN v_is_partial THEN 'Partial Payment Successful' ELSE 'Payment Successful' END,
    'You paid ৳' || p_amount::text || ' from your wallet for ' || v_fee.title || '. Receipt: ' || v_receipt,
    'payment_success',
    'payment_success',
    'payment',
    '✅',
    false,
    'transaction',
    v_txn_id
  );

  RETURN jsonb_build_object(
    'receipt_number', v_receipt,
    'reference_id', v_ref_id,
    'transaction_id', v_txn_id,
    'new_available_balance', v_new_balance,
    'remaining_fee_amount', v_remaining,
    'is_partial', v_is_partial
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pay_fee_from_wallet(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_fee_from_wallet(uuid, numeric) TO authenticated;
