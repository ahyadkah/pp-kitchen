-- ПП-кухня: начальная схема
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);

CREATE TABLE staff (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone_norm TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner','cook','courier')),
  is_active INTEGER NOT NULL DEFAULT 1,
  password_hash TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  password_changed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE TABLE login_attempts (id INTEGER PRIMARY KEY, login_norm TEXT NOT NULL, at TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0);
CREATE INDEX ix_login_attempts ON login_attempts(login_norm, at);
CREATE TABLE audit_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, staff_id TEXT, action TEXT NOT NULL, object_type TEXT, object_id TEXT, result TEXT, details TEXT);
CREATE INDEX ix_audit_at ON audit_log(at);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  addr TEXT NOT NULL DEFAULT '',
  mark TEXT NOT NULL DEFAULT '',
  src TEXT NOT NULL DEFAULT '',
  promo TEXT NOT NULL DEFAULT '',
  excl TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE client_notes (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  date TEXT NOT NULL,
  text TEXT NOT NULL,
  staff_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_client_notes ON client_notes(client_id);
CREATE TABLE subs (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  plan TEXT NOT NULL CHECK (plan IN ('lite','bal','sport')),
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 60),
  start TEXT NOT NULL,
  trial INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  paid INTEGER NOT NULL DEFAULT 0,
  pay_method TEXT NOT NULL DEFAULT '',
  collect INTEGER NOT NULL DEFAULT 0 CHECK (collect >= 0),
  stop_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX ix_subs_client ON subs(client_id);
CREATE TABLE sub_pauses (sub_id TEXT NOT NULL REFERENCES subs(id), date TEXT NOT NULL, PRIMARY KEY (sub_id, date));
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  who TEXT NOT NULL,
  channel TEXT NOT NULL,
  lunch INTEGER NOT NULL DEFAULT 0 CHECK (lunch >= 0),
  snack INTEGER NOT NULL DEFAULT 0 CHECK (snack >= 0),
  iftar INTEGER NOT NULL DEFAULT 0 CHECK (iftar >= 0),
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  deliver INTEGER NOT NULL DEFAULT 0,
  addr TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  paid INTEGER NOT NULL DEFAULT 0,
  pay_method TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX ix_orders_date ON orders(date);
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  request_id TEXT UNIQUE,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sub','order','other')),
  ref_id TEXT,
  who TEXT NOT NULL DEFAULT '',
  staff_id TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  cancelled_at TEXT,
  cancel_reason TEXT
);
CREATE INDEX ix_payments_date ON payments(date);
CREATE INDEX ix_payments_ref ON payments(ref_id);
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  request_id TEXT UNIQUE,
  date TEXT NOT NULL,
  cat TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  note TEXT NOT NULL DEFAULT '',
  staff_id TEXT,
  demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  cancelled_at TEXT,
  cancel_reason TEXT
);
CREATE INDEX ix_expenses_date ON expenses(date);
CREATE TABLE deliveries (
  date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ev','am')),
  ref_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  cash INTEGER NOT NULL DEFAULT 0,
  cash_accepted INTEGER NOT NULL DEFAULT 0,
  staff_id TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (date, kind, ref_id)
);
CREATE TABLE kitchen_marks (
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('done','bought')),
  key TEXT NOT NULL,
  staff_id TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (date, type, key)
);
CREATE TABLE pool_days (
  date TEXT NOT NULL,
  item TEXT NOT NULL,
  brought INTEGER NOT NULL DEFAULT 0 CHECK (brought >= 0),
  sold INTEGER NOT NULL DEFAULT 0 CHECK (sold >= 0),
  written_off INTEGER NOT NULL DEFAULT 0 CHECK (written_off >= 0),
  demo INTEGER NOT NULL DEFAULT 0,
  staff_id TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (date, item)
);
