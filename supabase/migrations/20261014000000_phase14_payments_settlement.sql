-- =============================================================================
-- Neo Cash AI — Phase 14: Payment Settlement, Receipt Generation, and Integrity
-- =============================================================================

-- Update transactions to allow null on legacy fields or set defaults
ALTER TABLE public.transactions
  ALTER COLUMN title DROP NOT NULL,
  ALTER COLUMN kind DROP NOT NULL,
  ALTER COLUMN status SET DEFAULT 'completed';

-- 1. Helper: credit wallet after successful payment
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
  -- Find or create wallet
  SELECT id INTO v_wallet_id
  FROM public.wallets
  WHERE user_id = p_user_id AND institution_id = p_institution_id;

  IF v_wallet_id IS NULL THEN
    INSERT INTO public.wallets (user_id, institution_id, balance, currency)
    VALUES (p_user_id, p_institution_id, 0, 'BDT')
    RETURNING id INTO v_wallet_id;
  END IF;

  -- Credit balance
  UPDATE public.wallets
  SET balance = balance + p_amount, updated_at = now()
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

-- 2. Helper: pay a fee from gateway
CREATE OR REPLACE FUNCTION public.pay_fee_from_gateway(
  p_user_id        uuid,
  p_fee_id         uuid,
  p_institution_id text,
  p_amount         numeric,
  p_tran_id        text,
  p_val_id         text,
  p_card_type      text
) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_txn_id   uuid;
  v_fee_amt  numeric;
  v_fee_stat text;
  v_fee_title text;
  v_receipt  text;
BEGIN
  SELECT amount, status, title INTO v_fee_amt, v_fee_stat, v_fee_title
  FROM public.fees WHERE id = p_fee_id AND user_id = p_user_id AND institution_id = p_institution_id;

  IF v_fee_stat IN ('paid', 'approved') THEN
    RAISE EXCEPTION 'Fee is already paid.';
  END IF;

  -- Mark fee paid
  UPDATE public.fees
  SET
    status    = 'paid',
    paid_date = now(),
    updated_at = now()
  WHERE id = p_fee_id;

  -- Generate receipt number
  v_receipt := 'RC-F-' || to_char(now(), 'YYYYMMDD') || '-' || substr(md5(random()::text), 1, 6);

  -- Record transaction
  INSERT INTO public.transactions (
    user_id, institution_id, amount, type, kind, status, title,
    fee_id, reference_id, receipt_number, payment_method, gateway_session
  ) VALUES (
    p_user_id, p_institution_id, p_amount, 'fee_payment', 'fee', 'completed', v_fee_title,
    p_fee_id, p_val_id, v_receipt, p_card_type, p_tran_id
  ) RETURNING id INTO v_txn_id;

  -- Create receipt
  INSERT INTO public.receipts (
    transaction_id, user_id, receipt_number, amount_bdt, receipt_type
  ) VALUES (
    v_txn_id, p_user_id, v_receipt, p_amount, 'fee'
  );

  RETURN v_txn_id;
END;
$$;

-- 3. Validation for Refund Limit
CREATE OR REPLACE FUNCTION public.validate_refund_amount()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.refunded_amount > NEW.amount THEN
    RAISE EXCEPTION 'Refund amount cannot exceed original transaction amount';
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE public.sslcommerz_sessions
  ADD COLUMN IF NOT EXISTS session_key      text,
  ADD COLUMN IF NOT EXISTS val_id           text,
  ADD COLUMN IF NOT EXISTS bank_tran_id     text,
  ADD COLUMN IF NOT EXISTS card_type        text,
  ADD COLUMN IF NOT EXISTS store_amount     numeric(14,2),
  ADD COLUMN IF NOT EXISTS ipn_received_at  timestamptz,
  ADD COLUMN IF NOT EXISTS ipn_raw          jsonb,
  ADD COLUMN IF NOT EXISTS refund_ref_id    text,
  ADD COLUMN IF NOT EXISTS refunded_amount  numeric(14,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS refunded_at      timestamptz,
  ADD COLUMN IF NOT EXISTS transaction_id   uuid REFERENCES public.transactions(id) ON DELETE SET NULL;

DROP TRIGGER IF EXISTS trg_validate_refund ON public.sslcommerz_sessions;
CREATE TRIGGER trg_validate_refund
  BEFORE UPDATE OF refunded_amount ON public.sslcommerz_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_refund_amount();
