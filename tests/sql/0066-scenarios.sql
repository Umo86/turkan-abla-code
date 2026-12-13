-- Behaviour checks for migration 0066 (r51 audit fixes).
-- Run INSIDE a transaction that is rolled back (tests/r51-migration-0066.test.mjs
-- does that when MIGRATION_TEST_DATABASE_URL points at a THROWAWAY database
-- that already has 0066 applied). Every check raises on failure.
-- fixtures
do $$ begin
  if to_regclass('auth.users') is not null then
    execute 'insert into auth.users (id, email) values (''11111111-1111-4111-8111-111111111111'',''biz@example.com''),(''22222222-2222-4222-8222-222222222222'',''cust@example.com''),(''33333333-3333-4333-8333-333333333333'',''staff@example.com'');';
  end if;
end $$;
insert into public.profiles (id, role, email) values
 ('11111111-1111-4111-8111-111111111111','business','biz@example.com'),
 ('22222222-2222-4222-8222-222222222222','customer','cust@example.com'),
 ('33333333-3333-4333-8333-333333333333','staff','staff@example.com');
insert into public.businesses (id, owner_id, business_name) values ('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Biz');
insert into public.products (id, business_id, kind, name, price_minor, stock, stock_reserved, active) values
 ('aaaaaaaa-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','physical','Oil',1000,10,0,true);
insert into public.gift_cards (id, business_id, code_hash, balance_minor, initial_balance_minor, status, expires_at)
 values ('bbbbbbbb-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','h1',5000,5000,'active',null);
insert into public.loyalty_accounts (business_id, customer_id, points) values ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',300);
insert into public.promotions (id, business_id, code, type, value, per_customer_limit) values
 ('cccccccc-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','ONCE','fixed',100,1);

-- M1: per-customer limit counts reserved orders
select public.reserve_checkout(jsonb_build_object(
  'id','dddddddd-0000-4000-8000-000000000001','business_id','11111111-1111-4111-8111-111111111111',
  'customer_id','22222222-2222-4222-8222-222222222222','payment_status','pending','order_status','pending','fulfillment','{}'::jsonb,'idempotency_key','k1',
  'lines','[{"productId":"aaaaaaaa-0000-4000-8000-000000000001","kind":"physical","name":"Oil","quantity":1}]'::jsonb,
  'quote','{"benefitMinor":100}'::jsonb,
  'benefit_reservation','{"type":"promotion","promotionId":"cccccccc-0000-4000-8000-000000000001"}'::jsonb)) is not null as first_checkout_ok;
do $$ begin
  perform public.reserve_checkout(jsonb_build_object(
    'id','dddddddd-0000-4000-8000-000000000002','business_id','11111111-1111-4111-8111-111111111111',
    'customer_id','22222222-2222-4222-8222-222222222222','payment_status','pending','order_status','pending','fulfillment','{}'::jsonb,'idempotency_key','k2',
    'lines','[{"productId":"aaaaaaaa-0000-4000-8000-000000000001","kind":"physical","name":"Oil","quantity":1}]'::jsonb,
    'quote','{"benefitMinor":100}'::jsonb,
    'benefit_reservation','{"type":"promotion","promotionId":"cccccccc-0000-4000-8000-000000000001"}'::jsonb));
  raise exception 'M1 FAIL: second checkout passed';
exception when others then
  if sqlerrm not like '%maximum number of times%' then raise; end if;
  raise notice 'M1 ok: %', sqlerrm;
end $$;
-- releasing the first order frees the customer again
select public.release_order_reservation('dddddddd-0000-4000-8000-000000000001');
select public.reserve_promotion_for_customer('cccccccc-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','booking-x') as after_release;
select public.reserve_promotion_for_customer('cccccccc-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','booking-y') as booking_hold_blocks;
do $$ begin
  if (select count(*) from public.promotion_holds where promotion_id = 'cccccccc-0000-4000-8000-000000000001' and ref = 'booking-y') <> 0 then
    raise exception 'M1 FAIL: a refused hold was stored';
  end if;
end $$;
select public.release_promotion_hold('cccccccc-0000-4000-8000-000000000001','booking-x');
select public.reserve_promotion_for_customer('cccccccc-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','booking-z') as after_hold_release;
do $$ begin
  if public.reserve_promotion_for_customer('cccccccc-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','booking-w') <> 'customer_limit' then
    raise exception 'M1 FAIL: a live booking hold did not count';
  end if;
end $$;

-- M4: paid order with gift card, cancel restores everything once
select public.reserve_checkout(jsonb_build_object(
  'id','dddddddd-0000-4000-8000-000000000003','business_id','11111111-1111-4111-8111-111111111111',
  'customer_id','22222222-2222-4222-8222-222222222222','payment_status','pending','order_status','pending','fulfillment','{}'::jsonb,'idempotency_key','k3',
  'lines','[{"productId":"aaaaaaaa-0000-4000-8000-000000000001","kind":"physical","name":"Oil","quantity":2}]'::jsonb,
  'quote','{"benefitMinor":1500,"loyaltyPointsToEarn":5}'::jsonb,
  'benefit_reservation','{"type":"gift_card","giftCardId":"bbbbbbbb-0000-4000-8000-000000000001"}'::jsonb)) is not null;
select (public.fulfill_order('dddddddd-0000-4000-8000-000000000003', 'pi_1', '[]'::jsonb)).payment_status as fulfilled;
select 'after fulfil' as at, (select stock from products where id='aaaaaaaa-0000-4000-8000-000000000001') stock,
  (select balance_minor from gift_cards where id='bbbbbbbb-0000-4000-8000-000000000001') gift,
  (select points from loyalty_accounts where customer_id='22222222-2222-4222-8222-222222222222') points;
select (public.cancel_paid_order('dddddddd-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111','{"refundId":"re_1"}'::jsonb)).order_status;
select 'after cancel' as at, (select stock from products where id='aaaaaaaa-0000-4000-8000-000000000001') stock,
  (select balance_minor from gift_cards where id='bbbbbbbb-0000-4000-8000-000000000001') gift,
  (select points from loyalty_accounts where customer_id='22222222-2222-4222-8222-222222222222') points,
  (select history->-1->>'type' from gift_cards where id='bbbbbbbb-0000-4000-8000-000000000001') last_history;
do $$ begin
  if (select stock from public.products where id='aaaaaaaa-0000-4000-8000-000000000001') <> 10 then raise exception 'M4 FAIL: stock'; end if;
  if (select balance_minor from public.gift_cards where id='bbbbbbbb-0000-4000-8000-000000000001') <> 5000 then raise exception 'M4 FAIL: gift card balance'; end if;
  if (select points from public.loyalty_accounts where customer_id='22222222-2222-4222-8222-222222222222') <> 300 then raise exception 'M4 FAIL: earned points not taken back'; end if;
end $$;
do $$ begin
  perform public.cancel_paid_order('dddddddd-0000-4000-8000-000000000003','11111111-1111-4111-8111-111111111111',null);
  raise exception 'L7 FAIL';
exception when others then
  if sqlerrm <> 'order_already_cancelled' then raise; end if;
  raise notice 'L7 ok: second cancel refused';
end $$;

-- M2/L2: offer quota counts creations and renewals
select (public.create_offer_within_quota('11111111-1111-4111-8111-111111111111',
  '{"title":"A","description":"d","original_price":"20","discounted_price":"10","expires_at":"2030-01-01T00:00:00Z"}'::jsonb, 2, 0)).status as offer1;
select (public.renew_offer_within_quota((select id from special_offers where title = 'A' limit 1),'11111111-1111-4111-8111-111111111111','2030-02-01T00:00:00Z',2,0)).extra->'renewedAtMs' is not null as renewed;
select public.offers_used_this_month('11111111-1111-4111-8111-111111111111',0) as used_two;
do $$ begin
  if public.offers_used_this_month('11111111-1111-4111-8111-111111111111',0) <> 2 then raise exception 'M2 FAIL: a renewal did not count'; end if;
end $$;
do $$ begin
  perform public.create_offer_within_quota('11111111-1111-4111-8111-111111111111','{"title":"B","description":"d","original_price":"20","discounted_price":"10"}'::jsonb, 2, 0);
  raise exception 'L2 FAIL';
exception when others then
  if sqlerrm <> 'offer_quota_reached' then raise; end if;
  raise notice 'L2 offers ok';
end $$;

-- M5: archived offer is not sold
update special_offers set status='archived' where business_id='11111111-1111-4111-8111-111111111111';
do $$ begin
  perform public.purchase_offer_voucher('cs_1',(select id from special_offers where business_id='11111111-1111-4111-8111-111111111111' limit 1),'22222222-2222-4222-8222-222222222222','C','c@x',10,'TA-1','2030-01-01');
  raise exception 'M5 FAIL';
exception when others then
  if sqlerrm not like '%no longer exists%' then raise; end if;
  raise notice 'M5 ok';
end $$;

-- L2: seats (limit 2 = owner + 1)
insert into staff_invites (id, business_id, email, role, token, status, invited_by, expires_at)
 values ('eeeeeeee-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','a@x','r','t1','pending','11111111-1111-4111-8111-111111111111',0),
        ('eeeeeeee-0000-4000-8000-000000000002','11111111-1111-4111-8111-111111111111','b@x','r','t2','pending','11111111-1111-4111-8111-111111111111',0);
do $$ begin
  if not public.reserve_staff_seat('11111111-1111-4111-8111-111111111111','eeeeeeee-0000-4000-8000-000000000001',2) then raise exception 'L2 FAIL: first seat'; end if;
  if public.reserve_staff_seat('11111111-1111-4111-8111-111111111111','eeeeeeee-0000-4000-8000-000000000002',2) then raise exception 'L2 FAIL: seat over the limit'; end if;
end $$;

-- L1: capped bookings
select (public.create_booking_capped(jsonb_build_object('id','f0000000-0000-4000-8000-000000000001','business_id','11111111-1111-4111-8111-111111111111','staff_id','s','price',0,'price_minor',0,'duration_mins',60,'channel','direct','currency','gbp','extra','{}'::jsonb,'date_str','2030-01-01','time_str','10:00','start_ms',1893492000000,'end_ms',1893495600000,'created_at',(extract(epoch from now())*1000)::bigint,'status','booked','payment_status','pending'), 1, 0)).id is not null as booking1;
do $$ begin
  perform public.create_booking_capped(jsonb_build_object('id','f0000000-0000-4000-8000-000000000002','business_id','11111111-1111-4111-8111-111111111111','staff_id','s','price',0,'price_minor',0,'duration_mins',60,'channel','direct','currency','gbp','extra','{}'::jsonb,'date_str','2030-01-02','time_str','10:00','start_ms',1893578400000,'end_ms',1893582000000,'created_at',(extract(epoch from now())*1000)::bigint,'status','booked','payment_status','not_required'), 1, 0);
  raise exception 'L1 FAIL';
exception when others then
  if sqlerrm <> 'plan_limit_reached' then raise; end if;
  raise notice 'L1 ok (a fresh unpaid hold counts)';
end $$;
