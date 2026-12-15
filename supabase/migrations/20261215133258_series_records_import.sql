create table public.series_records (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.catalog_series(id) on delete cascade,
  title text not null,
  catalogue_id text not null,
  billing_id text,
  order_date date,
  status text not null,
  sale_status text,
  source_file text not null,
  imported_at timestamptz not null default now(),
  constraint series_records_series_catalogue_unique unique (series_id, catalogue_id)
);

create index series_records_series_order_date_idx
  on public.series_records (series_id, order_date desc nulls last);

alter table public.series_records enable row level security;

grant select, insert, update, delete on public.series_records to authenticated;

create policy "Admins can manage series records" on public.series_records
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
