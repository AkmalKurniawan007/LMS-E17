-- LOCAL DUMMY ONLY. Seed helpers + pre-existing (pre-migration) payment_settled events. Run as postgres.
DO $$ BEGIN IF current_database() !~ '^e17_admin_wa_[a-z0-9_]+$' THEN RAISE EXCEPTION 'fresh admin-wa local target required'; END IF; END $$;
CREATE SCHEMA awt_test AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA awt_test FROM PUBLIC;

INSERT INTO public.users(id,email,full_name,role,phone) VALUES
 ('a0000000-0000-4000-8000-000000000001','buyer@dummy.invalid','DUMMY BUYER SECRETNAME','siswa','628000000001'),
 ('a0000000-0000-4000-8000-000000000002','admin@dummy.invalid','Dummy Admin','admin',NULL);
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES
 ('b0000000-0000-4000-8000-000000000001','dummy-program','Dummy Program','Dummy');
INSERT INTO public.checkout_gateway_accounts(id,provider,merchant_code,environment,is_active,allowed_channels) VALUES
 ('c0000000-0000-4000-8000-000000000001','duitku','DUMMYMC','sandbox',true,ARRAY['SNAP']);

-- Creates legacy order + invoice + payment_settled outbox event; returns outbox id.
CREATE FUNCTION awt_test.make_event(p_n int, p_program text DEFAULT 'OutSystems Developer', p_tier text DEFAULT 'Mentoring Plus',
  p_amount numeric DEFAULT 899000, p_paid timestamptz DEFAULT '2026-11-20 02:59:00+00', p_event_type text DEFAULT 'payment_settled')
RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v_order uuid := extensions.gen_random_uuid(); v_inv uuid := extensions.gen_random_uuid(); v_out uuid := extensions.gen_random_uuid();
BEGIN
  INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status)
  VALUES(v_order,'a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',p_program,'expert',p_tier,p_amount,'duitku','pending');
  INSERT INTO public.payment_invoices(id,order_id,user_id,program_id,merchant_order_id,merchant_code,environment,amount,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,status,paid_at,outbox_event_id)
  VALUES(v_inv,v_order,'a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','AWT-'||p_n||'-'||left(v_inv::text,8),'DUMMYMC','sandbox',greatest(round(p_amount)::bigint,1),'SNAP',repeat('a',64),'bundle','expert','c0000000-0000-4000-8000-000000000001','pending',p_paid,v_out);
  INSERT INTO public.notification_outbox(id,event_type,event_key,user_id,order_id,invoice_id,channel,recipient,template_key,payload)
  VALUES(v_out,p_event_type,'settlement:'||v_inv::text,'a0000000-0000-4000-8000-000000000001',v_order,v_inv,'in_app','a0000000-0000-4000-8000-000000000001','payment_settled_v1',
    jsonb_build_object('invoice_id',v_inv,'order_id',v_order,'fulfillment_status','fulfilled'));
  RETURN v_out;
END $$;

CREATE TABLE awt_test.pre(id uuid PRIMARY KEY);
INSERT INTO awt_test.pre SELECT awt_test.make_event(g) FROM generate_series(1,2) g;
SELECT 'seeded pre-existing events='||count(*) FROM awt_test.pre;
