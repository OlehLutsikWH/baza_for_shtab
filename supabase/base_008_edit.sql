-- Редагування робіт і запчастин у застосунку (08.12.2026).
-- Права на update/delete уже дає base_003_rls.sql (лише base_is_head()), тут — лише довідники.
-- Новий статус «Скасовано»: робота не знадобилась / замовлення запчастини скасоване.
insert into base_ref_values (kind, value, sort) values
  ('job_status', 'Скасовано', 4),
  ('part_status', 'Скасовано', 4)
on conflict (kind, value) do nothing;
