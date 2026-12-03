// Uses Node's built-in SQLite (Node 22.13+ / 24) - no native build tools needed
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const path = require('path');

const db = new DatabaseSync(path.join(__dirname, 'insurance.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

// Small transaction helper (same usage as before: db.transaction(fn)())
db.transaction = (fn) => (...args) => {
  db.exec('BEGIN');
  try {
    const result = fn(...args);
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
};

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('health','vehicle','life')),
  description TEXT,
  rate_per_thousand REAL NOT NULL,      -- yearly premium per 1000 of sum insured
  min_sum INTEGER NOT NULL,
  max_sum INTEGER NOT NULL,
  duration_months INTEGER NOT NULL DEFAULT 12,
  coverage TEXT,                         -- comma separated highlights
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  policy_number TEXT UNIQUE NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  sum_insured INTEGER NOT NULL,
  premium REAL NOT NULL,
  details TEXT,                          -- JSON: age / vehicle info etc.
  nominee_name TEXT,
  nominee_relation TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','REJECTED','EXPIRED')),
  start_date TEXT,
  end_date TEXT,
  admin_note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  policy_id INTEGER NOT NULL REFERENCES policies(id),
  amount REAL NOT NULL,
  method TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SUCCESS',
  paid_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_number TEXT UNIQUE NOT NULL,
  policy_id INTEGER NOT NULL REFERENCES policies(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount REAL NOT NULL,
  approved_amount REAL,
  incident_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SUBMITTED'
    CHECK (status IN ('SUBMITTED','UNDER_REVIEW','APPROVED','REJECTED','SETTLED')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS claim_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_id INTEGER NOT NULL REFERENCES claims(id),
  doc_type TEXT NOT NULL,               -- bill, discharge_summary, prescription, report, photo, other
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS claim_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  claim_id INTEGER NOT NULL REFERENCES claims(id),
  status TEXT NOT NULL,
  note TEXT,
  changed_by INTEGER REFERENCES users(id),
  changed_at TEXT DEFAULT (datetime('now'))
);
`);

// ---------- Seed data (only on first run) ----------
const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
if (userCount === 0) {
  const insUser = db.prepare(
    'INSERT INTO users (name,email,phone,password_hash,role) VALUES (?,?,?,?,?)'
  );
  insUser.run('Admin', 'admin@insure.com', '9999999999', bcrypt.hashSync('admin123', 10), 'admin');
  insUser.run('Demo Customer', 'demo@insure.com', '8888888888', bcrypt.hashSync('demo123', 10), 'customer');

  const insProd = db.prepare(`INSERT INTO products
    (name,type,description,rate_per_thousand,min_sum,max_sum,duration_months,coverage)
    VALUES (?,?,?,?,?,?,?,?)`);
  insProd.run('Family Health Shield', 'health',
    'Comprehensive health cover for you and your family.', 6.5, 200000, 2500000, 12,
    'Hospitalisation,Pre & post hospitalisation,Day-care procedures,Ambulance cover');
  insProd.run('Senior Care Plus', 'health',
    'Health insurance designed for people above 60.', 11, 100000, 1000000, 12,
    'Pre-existing diseases after 1 year,Annual health check-up,Domiciliary treatment');
  insProd.run('Smart Car Comprehensive', 'vehicle',
    'Own damage + third-party cover for private cars.', 22, 200000, 3000000, 12,
    'Own damage,Third-party liability,Zero depreciation,Roadside assistance');
  insProd.run('Two-Wheeler Secure', 'vehicle',
    'Complete protection for your bike or scooter.', 28, 30000, 300000, 12,
    'Own damage,Third-party liability,Personal accident cover');
  insProd.run('Term Life Protect', 'life',
    'Pure term life cover with high sum assured at low cost.', 1.2, 2500000, 20000000, 120,
    'Death benefit,Terminal illness cover,Tax benefits u/s 80C');
}

module.exports = db;
