-- =============================================================================
-- Neo Cash AI Phase 41: Fix credit_wallet_after_payment column mismatch
-- Fixes PostgreSQL 42703: column "balance" does not exist
-- =============================================================================

CREATE OR REPLACE FUNCTION public.credit_wallet_after_payment(
  p_user_id        uuid,
  p_institution_id text,
  p_amount         numeric,
  p_tran_id        text,
  p_val_id         text,
  p_card_type      text
) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_wallet_id  uuid;
  v_txn_id     uuid;
  v_receipt    text;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero.';
  END IF;

  -- Find or create wallet, and lock it FOR UPDATE
  SELECT id INTO v_wallet_id
  FROM public.wallets
  WHERE user_id = p_user_id AND institution_id = p_institution_id
  FOR UPDATE;

  IF v_wallet_id IS NULL THEN
    INSERT INTO public.wallets (user_id, institution_id, available_balance, wallet_balance)
    VALUES (p_user_id, p_institution_id, 0, 0)
    RETURNING id INTO v_wallet_id;
  END IF;

  -- Idempotency check AFTER acquiring the wallet lock
  SELECT id INTO v_txn_id FROM public.transactions
  WHERE gateway_session = p_tran_id AND type = 'wallet_topup' AND status = 'completed';

  IF v_txn_id IS NOT NULL THEN
    RETURN v_txn_id;
  END IF;

  -- Credit balance using canonical columns
  UPDATE public.wallets
  SET
    available_balance = available_balance + p_amount,
    wallet_balance = wallet_balance + p_amount,
    updated_at = now()
  WHERE id = v_wallet_id;

  -- Generate receipt number
  v_receipt := 'RC-W-' || to_char(now(), 'YYYYMMDD') || '-' || substr(md5(random()::text), 1, 6);

  -- Record transaction
  INSERT INTO public.transactions (
    user_id, institution_id, amount, type, kind, status, title,
    reference_id, receipt_number, payment_method, gateway_session
  ) VALUES (
    p_user_id, p_institution_id, p_amount, 'wallet_topup', 'topup', 'completed', 'Wallet Top-up',
    p_val_id, v_receipt, p_card_type, p_tran_id
  ) RETURNING id INTO v_txn_id;

  -- Create receipt
  INSERT INTO public.receipts (
    transaction_id, user_id, receipt_number, amount_bdt, receipt_type
  ) VALUES (
    v_txn_id, p_user_id, v_receipt, p_amount, 'topup'
  );

  RETURN v_txn_id;
END;
$$;

REVOKE ALL ON FUNCTION public.credit_wallet_after_payment(uuid, text, numeric, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_wallet_after_payment(uuid, text, numeric, text, text, text) TO service_role;
