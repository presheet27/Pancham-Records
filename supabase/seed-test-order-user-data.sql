-- Reversible demo data for the admin Orders and Users screens.
-- Every customer uses test.pancham+...@example.com and every order is prefixed TEST-ORD.
-- Remove the records with the cleanup statements at the bottom when finished.

insert into public.customers (full_name, email, phone, status)
select seed.full_name, seed.email, seed.phone, 'active'
from (values
  ('TEST Customer 01', 'test.pancham+customer01@example.com', '+91 90000 00001'),
  ('TEST Customer 02', 'test.pancham+customer02@example.com', '+91 90000 00002'),
  ('TEST Customer 03', 'test.pancham+customer03@example.com', '+91 90000 00003'),
  ('TEST Customer 04', 'test.pancham+customer04@example.com', '+91 90000 00004'),
  ('TEST Customer 05', 'test.pancham+customer05@example.com', '+91 90000 00005')
) as seed(full_name, email, phone)
where not exists (
  select 1 from public.customers existing where existing.email = seed.email
);

insert into public.orders (
  order_number, order_type, customer_id, customer_name, customer_email, customer_phone,
  shipping_address, status, payment_status, payment_method, currency,
  subtotal, shipping_amount, total_amount, notes
)
select seed.order_number, 'online', customer.id, customer.full_name, customer.email, customer.phone,
       jsonb_build_object('name', customer.full_name, 'line1', 'TEST address - delete this sample', 'city', 'Mumbai', 'state', 'Maharashtra', 'postal_code', '400001', 'country', 'IN'),
       seed.status, 'unpaid', 'TEST only', 'INR', seed.amount, 0, seed.amount,
       'TEST DATA: seeded sample order; safe to delete.'
from (values
  ('TEST-ORD-001', 'pending', 1250::numeric),
  ('TEST-ORD-002', 'confirmed', 1899::numeric),
  ('TEST-ORD-003', 'processing', 2400::numeric),
  ('TEST-ORD-004', 'shipped', 3200::numeric),
  ('TEST-ORD-005', 'delivered', 975::numeric)
) as seed(order_number, status, amount)
join public.customers customer on customer.email = 'test.pancham+customer' || right(seed.order_number, 2) || '@example.com'
where not exists (
  select 1 from public.orders existing where existing.order_number = seed.order_number
);

-- The email local part uses the two-digit sample index; link each order to its matching customer.
-- Insert any missing demo line items. product_id is NULL because these are sample rows, not inventory.
insert into public.order_items (order_id, product_id, product_code, product_title, quantity, unit_price, line_total)
select orders.id, null, null, 'TEST ITEM - Demo Vinyl Record ' || right(orders.order_number, 3), 1,
       orders.total_amount, orders.total_amount
from public.orders
where orders.order_number in ('TEST-ORD-001','TEST-ORD-002','TEST-ORD-003','TEST-ORD-004','TEST-ORD-005')
  and orders.notes like 'TEST DATA:%'
  and not exists (
    select 1 from public.order_items item
    where item.order_id = orders.id and item.product_title like 'TEST ITEM - Demo Vinyl Record%'
  );

-- Cleanup (run only when the demo data is no longer needed):
-- delete from public.orders where notes like 'TEST DATA:%' and order_number like 'TEST-ORD-%';
-- delete from public.customers where email like 'test.pancham+%@example.com';
