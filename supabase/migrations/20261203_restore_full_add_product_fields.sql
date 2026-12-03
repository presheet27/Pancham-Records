alter table public.products
  add column if not exists condition_type text,
  add column if not exists condition_of_cover text,
  add column if not exists condition_of_record text,
  add column if not exists max_quantity integer not null default 0,
  add column if not exists free_courier_charge boolean not null default false,
  add column if not exists artists jsonb not null default '[]'::jsonb,
  add column if not exists lyricists jsonb not null default '[]'::jsonb,
  add column if not exists music_directors jsonb not null default '[]'::jsonb,
  add column if not exists country text,
  add column if not exists language text,
  add column if not exists product_tag text,
  add column if not exists product_details jsonb not null default '[]'::jsonb,
  add column if not exists media_count integer not null default 0,
  add column if not exists media jsonb not null default '[]'::jsonb;

insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "Admins can upload Pancham product images" on storage.objects;
create policy "Admins can upload Pancham product images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'product-images'
  and exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
);

drop policy if exists "Admins can update Pancham product images" on storage.objects;
create policy "Admins can update Pancham product images"
on storage.objects for update to authenticated
using (
  bucket_id = 'product-images'
  and exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
)
with check (
  bucket_id = 'product-images'
  and exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
);

drop policy if exists "Admins can delete Pancham product images" on storage.objects;
create policy "Admins can delete Pancham product images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'product-images'
  and exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))
);
