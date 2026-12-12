-- Part of a budget line's paid amount that the hosts (groom, bride, family) paid the vendor themselves,
-- not out of pledge money. Cash in hand = collected - (paid - host_paid).
alter table public.budget_items
  add column if not exists host_paid bigint not null default 0;

alter table public.budget_items
  drop constraint if exists budget_items_host_paid_check;
alter table public.budget_items
  add constraint budget_items_host_paid_check check (host_paid >= 0 and host_paid <= paid_amount);
