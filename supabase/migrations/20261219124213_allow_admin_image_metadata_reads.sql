drop policy if exists "Admins can read Pancham product image metadata" on storage.objects;

create policy "Admins can read Pancham product image metadata"
on storage.objects for select to authenticated
using (
  bucket_id = 'product-images'
  and exists (
    select 1
    from public.admin_users a
    where a.user_id = (select auth.uid())
  )
);
