-- Catering lines: price per plate x guests, final headcount date, what the price covers, tasting date.
alter table public.budget_items
  add column if not exists price_per_plate bigint check (price_per_plate is null or price_per_plate >= 0),
  add column if not exists guests integer check (guests is null or guests >= 0),
  add column if not exists headcount_due_on date,
  add column if not exists headcount_confirmed boolean not null default false,
  add column if not exists includes text[],
  add column if not exists tasting_on date;
