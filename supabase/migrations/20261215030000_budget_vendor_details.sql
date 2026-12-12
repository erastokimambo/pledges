-- Vendor details on each budget item: who to call, where they are, and whether their number is on WhatsApp.
-- Super admins read these across all events (budget_items_read already allows it) to build a vendor directory.
alter table public.budget_items
  add column vendor_contact text,
  add column vendor_phone text check (vendor_phone is null or vendor_phone ~ '^\+[0-9]{8,15}$'),
  add column vendor_whatsapp boolean not null default false,
  add column vendor_location text,
  add column vendor_email text,
  add column vendor_notes text;
create index budget_items_vendor_phone_idx on public.budget_items (vendor_phone) where vendor_phone is not null;
