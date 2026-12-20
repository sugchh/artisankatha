-- What a copy of the store's database holds, for open.sh and restore.sh.
select 'pieces', count(*)::text from product where deleted_at is null
union all
select 'photographs', count(*)::text from image where deleted_at is null
union all
select 'customers', count(*)::text from customer where deleted_at is null
union all
select 'orders', count(*)::text from "order" where deleted_at is null
union all
select 'newest order', coalesce('#' || max(display_id), 'none') from "order"
union all
select 'last change', coalesce(to_char(
  (select max(updated_at) from (
    select updated_at from product
    union all select updated_at from customer
    union all select updated_at from "order"
  ) changes) at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH24:MI:SS "IST"'), 'none')
