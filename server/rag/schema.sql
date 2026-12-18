-- Openstar RAG database. Dữ liệu trong bản seed là DỮ LIỆU GIẢ (is_dummy = 1).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role INTEGER NOT NULL CHECK (role IN (1, 3)),   -- 0 (khách) không có tài khoản; 1 sinh viên; 3 admin
  is_dummy INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  is_dummy INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS user_groups (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, group_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,                          -- vd: gioi-thieu, thiet-bi, an-toan...
  visibility TEXT NOT NULL CHECK (visibility IN ('public', 'internal')),
  group_id TEXT REFERENCES groups(id),             -- internal + NULL = mọi sinh viên; internal + group = chỉ nhóm đó
  body TEXT NOT NULL,
  is_dummy INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  CHECK (visibility = 'internal' OR group_id IS NULL)
);
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding BLOB                                   -- để dành cho embedding cloud (bước 2)
);
-- FTS5 độc lập, rowid = chunks.id; không phân biệt dấu tiếng Việt.
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  content, title, tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,                              -- server, jetson, raspberry-pi, ...
  location TEXT,
  specs TEXT,
  is_dummy INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES devices(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  start_at TEXT NOT NULL,                          -- ISO 8601 UTC
  end_at TEXT NOT NULL,
  purpose TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  is_dummy INTEGER NOT NULL DEFAULT 0,
  CHECK (end_at > start_at)
);
CREATE INDEX IF NOT EXISTS idx_bookings_device ON bookings(device_id, start_at);

CREATE TABLE IF NOT EXISTS soil_readings (
  id INTEGER PRIMARY KEY,
  plot TEXT NOT NULL,
  taken_at TEXT NOT NULL,
  moisture_pct REAL, nitrogen_mgkg REAL, phosphorus_mgkg REAL, potassium_mgkg REAL,
  ph REAL, temp_c REAL,
  is_dummy INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_soil ON soil_readings(plot, taken_at);

CREATE TABLE IF NOT EXISTS robots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  battery_pct INTEGER,
  location TEXT,
  note TEXT,
  is_dummy INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS work_schedule (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,                               -- YYYY-MM-DD
  start_time TEXT, end_time TEXT,
  title TEXT NOT NULL,
  group_id TEXT REFERENCES groups(id),
  is_dummy INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  user_id TEXT,
  role INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail TEXT,
  allowed INTEGER NOT NULL
);
