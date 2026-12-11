-- Migration: общие настройки приложения (порядок ролей в каскаде комиссий)

CREATE TABLE IF NOT EXISTS app_settings (
  key        VARCHAR(80) PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app_settings (key, value)
VALUES ('commission_role_order', '["master", "reception", "admin"]'::jsonb)
ON CONFLICT (key) DO NOTHING;
