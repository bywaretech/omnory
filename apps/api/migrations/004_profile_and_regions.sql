ALTER TABLE accounts
  ADD COLUMN display_name text NOT NULL DEFAULT '',
  ADD COLUMN avatar text,
  ADD COLUMN login_countries text[] NOT NULL DEFAULT '{}',
  ADD COLUMN backup_countries text[] NOT NULL DEFAULT '{}';
