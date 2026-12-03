const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('./db');
const { signToken, auth, adminOnly, calculatePremium, genNumber, addMonths } = require('./utils');

const app = express();
app.use(cors());
app.use(express.json());

// Wrap handlers so thrown errors become clean 400 responses
const h = (fn) => (req, res) => {
  try {
    fn(req, res);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};

// Mark policies whose end date has passed as EXPIRED
function expirePolicies() {
  db.prepare(`UPDATE policies SET status='EXPIRED'
              WHERE status='ACTIVE' AND end_date < date('now')`).run();
}

/* ============================ AUTH ============================ */
app.post('/api/auth/register', h((req, res) => {
  const { name, email, phone, password } = req.body;
  if (!name || !email || !password) throw new Error('Name, email and password are required');
  if (password.length < 6) throw new Error('Password must be at least 6 characters');
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase()))
    throw new Error('Email already registered');
  const info = db.prepare('INSERT INTO users (name,email,phone,password_hash) VALUES (?,?,?,?)')
    .run(name, email.toLowerCase(), phone || null, bcrypt.hashSync(password, 10));
  const user = { id: info.lastInsertRowid, name, email, role: 'customer' };
  res.json({ token: signToken(user), user });
}));

app.post('/api/auth/login', h((req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email=?').get((email || '').toLowerCase());
  if (!user || !bcrypt.compareSync(password || '', user.password_hash))
    return res.status(401).json({ error: 'Invalid email or password' });
  const { password_hash, ...safe } = user;
  res.json({ token: signToken(user), user: safe });
}));

app.get('/api/auth/me', auth, (req, res) => {
  const user = db.prepare('SELECT id,name,email,phone,role,created_at FROM users WHERE id=?').get(req.user.id);
  res.json(user);
});

/* ========================== PRODUCTS ========================== */
app.get('/api/products', (req, res) => {
  const { type } = req.query;
  const rows = type
    ? db.prepare('SELECT * FROM products WHERE active=1 AND type=? ORDER BY id').all(type)
    : db.prepare('SELECT * FROM products WHERE active=1 ORDER BY id').all();
  res.json(rows);
});

app.get('/api/products/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Plan not found' });
  res.json(p);
});

app.post('/api/products/:id/quote', h((req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Plan not found' });
  res.json(calculatePremium(p, req.body.sumInsured, req.body.details));
}));

/* ========================== POLICIES ========================== */
// Buy a policy: calculates premium server-side, records (mock) payment
app.post('/api/policies', auth, h((req, res) => {
  const { productId, sumInsured, details = {}, nomineeName, nomineeRelation, paymentMethod } = req.body;
  const p = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(productId);
  if (!p) throw new Error('Plan not found');
  if (p.type === 'life' && !nomineeName) throw new Error('Nominee is required for life insurance');
  if (!paymentMethod) throw new Error('Select a payment method');

  const quote = calculatePremium(p, sumInsured, details);

  const tx = db.transaction(() => {
    const info = db.prepare(`INSERT INTO policies
      (policy_number,user_id,product_id,sum_insured,premium,details,nominee_name,nominee_relation)
      VALUES (?,?,?,?,?,?,?,?)`).run(
      genNumber('POL'), req.user.id, p.id, Number(sumInsured), quote.totalPremium,
      JSON.stringify(details), nomineeName || null, nomineeRelation || null
    );
    // NOTE: replace this with Razorpay/Stripe in production
    db.prepare('INSERT INTO payments (policy_id,amount,method,transaction_id) VALUES (?,?,?,?)')
      .run(info.lastInsertRowid, quote.totalPremium, paymentMethod, 'TXN' + Date.now());
    return info.lastInsertRowid;
  });
  const id = tx();
  res.json(db.prepare('SELECT * FROM policies WHERE id=?').get(id));
}));

app.get('/api/policies/my', auth, (req, res) => {
  expirePolicies();
  res.json(db.prepare(`SELECT po.*, pr.name AS product_name, pr.type
    FROM policies po JOIN products pr ON pr.id = po.product_id
    WHERE po.user_id=? ORDER BY po.id DESC`).all(req.user.id));
});

app.get('/api/policies/:id', auth, (req, res) => {
  expirePolicies();
  const policy = db.prepare(`SELECT po.*, pr.name AS product_name, pr.type, pr.coverage,
      pr.duration_months, u.name AS customer_name, u.email AS customer_email
    FROM policies po JOIN products pr ON pr.id = po.product_id
    JOIN users u ON u.id = po.user_id WHERE po.id=?`).get(req.params.id);
  if (!policy) return res.status(404).json({ error: 'Policy not found' });
  if (req.user.role !== 'admin' && policy.user_id !== req.user.id)
    return res.status(403).json({ error: 'Not your policy' });
  policy.payments = db.prepare('SELECT * FROM payments WHERE policy_id=? ORDER BY id DESC').all(policy.id);
  policy.claims = db.prepare('SELECT * FROM claims WHERE policy_id=? ORDER BY id DESC').all(policy.id);
  res.json(policy);
});

// Renew an ACTIVE (near expiry) or EXPIRED policy -> new 12/120-month term
app.post('/api/policies/:id/renew', auth, h((req, res) => {
  expirePolicies();
  const po = db.prepare(`SELECT po.*, pr.duration_months FROM policies po
    JOIN products pr ON pr.id=po.product_id WHERE po.id=? AND po.user_id=?`).get(req.params.id, req.user.id);
  if (!po) throw new Error('Policy not found');
  if (!['ACTIVE', 'EXPIRED'].includes(po.status)) throw new Error('Only active or expired policies can be renewed');
  const from = po.status === 'ACTIVE' ? po.end_date : new Date().toISOString().slice(0, 10);
  db.transaction(() => {
    db.prepare('INSERT INTO payments (policy_id,amount,method,transaction_id) VALUES (?,?,?,?)')
      .run(po.id, po.premium, req.body.paymentMethod || 'UPI', 'TXN' + Date.now());
    db.prepare(`UPDATE policies SET status='ACTIVE', start_date=COALESCE(start_date, ?), end_date=? WHERE id=?`)
      .run(from, addMonths(from, po.duration_months), po.id);
  })();
  res.json({ ok: true });
}));

/* =========================== CLAIMS =========================== */
app.post('/api/claims', auth, h((req, res) => {
  const { policyId, amount, incidentDate, reason } = req.body;
  expirePolicies();
  const po = db.prepare('SELECT * FROM policies WHERE id=? AND user_id=?').get(policyId, req.user.id);
  if (!po) throw new Error('Policy not found');
  if (po.status !== 'ACTIVE') throw new Error('Claims can only be filed on active policies');
  if (!amount || amount <= 0) throw new Error('Enter a valid claim amount');
  if (!incidentDate || !reason) throw new Error('Incident date and reason are required');
  if (incidentDate < po.start_date || incidentDate > new Date().toISOString().slice(0, 10))
    throw new Error('Incident date must be within the policy period and not in the future');

  const used = db.prepare(`SELECT COALESCE(SUM(COALESCE(approved_amount, amount)),0) AS s
    FROM claims WHERE policy_id=? AND status IN ('APPROVED','SETTLED')`).get(po.id).s;
  if (Number(amount) > po.sum_insured - used)
    throw new Error(`Claim exceeds remaining cover of ₹${(po.sum_insured - used).toLocaleString('en-IN')}`);

  const id = db.transaction(() => {
    const info = db.prepare(`INSERT INTO claims (claim_number,policy_id,user_id,amount,incident_date,reason)
      VALUES (?,?,?,?,?,?)`).run(genNumber('CLM'), po.id, req.user.id, Number(amount), incidentDate, reason);
    db.prepare('INSERT INTO claim_history (claim_id,status,note,changed_by) VALUES (?,?,?,?)')
      .run(info.lastInsertRowid, 'SUBMITTED', 'Claim submitted by customer', req.user.id);
    return info.lastInsertRowid;
  })();
  res.json(db.prepare('SELECT * FROM claims WHERE id=?').get(id));
}));

app.get('/api/claims/my', auth, (req, res) => {
  res.json(db.prepare(`SELECT c.*, po.policy_number, pr.name AS product_name
    FROM claims c JOIN policies po ON po.id=c.policy_id JOIN products pr ON pr.id=po.product_id
    WHERE c.user_id=? ORDER BY c.id DESC`).all(req.user.id));
});

app.get('/api/claims/:id', auth, (req, res) => {
  const c = db.prepare(`SELECT c.*, po.policy_number, po.sum_insured, pr.name AS product_name,
      u.name AS customer_name, u.email AS customer_email
    FROM claims c JOIN policies po ON po.id=c.policy_id JOIN products pr ON pr.id=po.product_id
    JOIN users u ON u.id=c.user_id WHERE c.id=?`).get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Claim not found' });
  if (req.user.role !== 'admin' && c.user_id !== req.user.id)
    return res.status(403).json({ error: 'Not your claim' });
  c.history = db.prepare(`SELECT ch.*, u.name AS changed_by_name FROM claim_history ch
    LEFT JOIN users u ON u.id=ch.changed_by WHERE claim_id=? ORDER BY ch.id`).all(c.id);
  c.documents = db.prepare(`SELECT d.id, d.doc_type, d.original_name, d.mime_type, d.size, d.uploaded_at,
      u.name AS uploaded_by_name FROM claim_documents d LEFT JOIN users u ON u.id=d.uploaded_by
    WHERE claim_id=? ORDER BY d.id`).all(c.id);
  res.json(c);
});

/* ====================== CLAIM DOCUMENTS ====================== */
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const DOC_TYPES = ['bill', 'discharge_summary', 'prescription', 'report', 'photo', 'other'];

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    // random file name on disk; the original name is kept in the database
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 }, // 5 MB each, max 5 per upload
  fileFilter: (req, file, cb) =>
    ALLOWED_TYPES.includes(file.mimetype) ? cb(null, true) : cb(new Error('Only PDF, JPG and PNG files are allowed')),
});

// Who may see/upload: the claim's owner or an admin
function claimForUser(claimId, user) {
  const c = db.prepare('SELECT * FROM claims WHERE id=?').get(claimId);
  if (!c) throw new Error('Claim not found');
  if (user.role !== 'admin' && c.user_id !== user.id) throw new Error('Not your claim');
  return c;
}

app.post('/api/claims/:id/documents', auth, (req, res) => {
  upload.array('files', 5)(req, res, (err) => {
    const cleanup = () => (req.files || []).forEach((f) => fs.rm(f.path, { force: true }, () => {}));
    try {
      if (err) throw new Error(err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be under 5 MB' : err.message);
      const c = claimForUser(req.params.id, req.user);
      if (['SETTLED', 'REJECTED'].includes(c.status)) throw new Error('Cannot add documents to a closed claim');
      if (!req.files?.length) throw new Error('Choose at least one file');
      const docType = DOC_TYPES.includes(req.body.docType) ? req.body.docType : 'other';
      const ins = db.prepare(`INSERT INTO claim_documents
        (claim_id,doc_type,original_name,stored_name,mime_type,size,uploaded_by) VALUES (?,?,?,?,?,?,?)`);
      db.transaction(() => {
        req.files.forEach((f) => ins.run(c.id, docType, f.originalname, f.filename, f.mimetype, f.size, req.user.id));
        db.prepare('INSERT INTO claim_history (claim_id,status,note,changed_by) VALUES (?,?,?,?)')
          .run(c.id, c.status, `${req.files.length} document(s) uploaded (${docType.replace('_', ' ')})`, req.user.id);
      })();
      res.json({ ok: true, uploaded: req.files.length });
    } catch (e) {
      cleanup();
      res.status(400).json({ error: e.message });
    }
  });
});

app.get('/api/documents/:id', auth, h((req, res) => {
  const d = db.prepare('SELECT * FROM claim_documents WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Document not found' });
  claimForUser(d.claim_id, req.user);
  res.setHeader('Content-Type', d.mime_type);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(d.original_name)}"`);
  res.sendFile(path.join(UPLOAD_DIR, d.stored_name));
}));

/* ============================ ADMIN ============================ */
const admin = express.Router();
admin.use(auth, adminOnly);

admin.get('/stats', (req, res) => {
  expirePolicies();
  const one = (sql) => db.prepare(sql).get();
  res.json({
    customers: one(`SELECT COUNT(*) c FROM users WHERE role='customer'`).c,
    activePolicies: one(`SELECT COUNT(*) c FROM policies WHERE status='ACTIVE'`).c,
    pendingPolicies: one(`SELECT COUNT(*) c FROM policies WHERE status='PENDING'`).c,
    premiumCollected: one(`SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='SUCCESS'`).s,
    openClaims: one(`SELECT COUNT(*) c FROM claims WHERE status IN ('SUBMITTED','UNDER_REVIEW','APPROVED')`).c,
    claimsPaid: one(`SELECT COALESCE(SUM(approved_amount),0) s FROM claims WHERE status='SETTLED'`).s,
    byType: db.prepare(`SELECT pr.type, COUNT(*) count, COALESCE(SUM(po.premium),0) premium
      FROM policies po JOIN products pr ON pr.id=po.product_id
      WHERE po.status IN ('ACTIVE','EXPIRED') GROUP BY pr.type`).all(),
    claimsByStatus: db.prepare(`SELECT status, COUNT(*) count FROM claims GROUP BY status`).all(),
  });
});

admin.get('/policies', (req, res) => {
  expirePolicies();
  const { status } = req.query;
  const where = status ? 'WHERE po.status=?' : '';
  res.json(db.prepare(`SELECT po.*, pr.name AS product_name, pr.type, u.name AS customer_name, u.email AS customer_email
    FROM policies po JOIN products pr ON pr.id=po.product_id JOIN users u ON u.id=po.user_id
    ${where} ORDER BY po.id DESC`).all(...(status ? [status] : [])));
});

admin.patch('/policies/:id', h((req, res) => {
  const { action, note } = req.body; // action: approve | reject
  const po = db.prepare(`SELECT po.*, pr.duration_months FROM policies po
    JOIN products pr ON pr.id=po.product_id WHERE po.id=?`).get(req.params.id);
  if (!po) throw new Error('Policy not found');
  if (po.status !== 'PENDING') throw new Error('Only pending policies can be approved or rejected');
  if (action === 'approve') {
    const start = new Date().toISOString().slice(0, 10);
    db.prepare(`UPDATE policies SET status='ACTIVE', start_date=?, end_date=?, admin_note=? WHERE id=?`)
      .run(start, addMonths(start, po.duration_months), note || null, po.id);
  } else if (action === 'reject') {
    if (!note) throw new Error('Please give a reason for rejection');
    db.prepare(`UPDATE policies SET status='REJECTED', admin_note=? WHERE id=?`).run(note, po.id);
    db.prepare(`UPDATE payments SET status='REFUNDED' WHERE policy_id=?`).run(po.id);
  } else throw new Error('Invalid action');
  res.json({ ok: true });
}));

admin.get('/claims', (req, res) => {
  const { status } = req.query;
  const where = status ? 'WHERE c.status=?' : '';
  res.json(db.prepare(`SELECT c.*, po.policy_number, pr.name AS product_name, u.name AS customer_name,
      (SELECT COUNT(*) FROM claim_documents WHERE claim_id=c.id) AS doc_count
    FROM claims c JOIN policies po ON po.id=c.policy_id JOIN products pr ON pr.id=po.product_id
    JOIN users u ON u.id=c.user_id ${where} ORDER BY c.id DESC`).all(...(status ? [status] : [])));
});

// Allowed claim workflow transitions
const CLAIM_FLOW = {
  SUBMITTED: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: ['SETTLED'],
  REJECTED: [],
  SETTLED: [],
};

admin.patch('/claims/:id', h((req, res) => {
  const { status, note, approvedAmount } = req.body;
  const c = db.prepare('SELECT * FROM claims WHERE id=?').get(req.params.id);
  if (!c) throw new Error('Claim not found');
  if (!CLAIM_FLOW[c.status].includes(status))
    throw new Error(`Cannot move claim from ${c.status} to ${status}`);
  if (status === 'REJECTED' && !note) throw new Error('Please give a reason for rejection');

  let approved = c.approved_amount;
  if (status === 'APPROVED') {
    approved = Number(approvedAmount ?? c.amount);
    if (!approved || approved <= 0 || approved > c.amount)
      throw new Error('Approved amount must be between 1 and the claimed amount');
  }
  db.transaction(() => {
    db.prepare('UPDATE claims SET status=?, approved_amount=? WHERE id=?').run(status, approved, c.id);
    db.prepare('INSERT INTO claim_history (claim_id,status,note,changed_by) VALUES (?,?,?,?)')
      .run(c.id, status, note || null, req.user.id);
  })();
  res.json({ ok: true });
}));

admin.get('/products', (req, res) => {
  res.json(db.prepare('SELECT * FROM products ORDER BY id').all());
});

admin.post('/products', h((req, res) => {
  const { name, type, description, rate_per_thousand, min_sum, max_sum, duration_months, coverage } = req.body;
  if (!name || !type || !rate_per_thousand || !min_sum || !max_sum) throw new Error('Fill all required fields');
  if (Number(min_sum) >= Number(max_sum)) throw new Error('Min sum must be less than max sum');
  const info = db.prepare(`INSERT INTO products
    (name,type,description,rate_per_thousand,min_sum,max_sum,duration_months,coverage) VALUES (?,?,?,?,?,?,?,?)`)
    .run(name, type, description || '', Number(rate_per_thousand), Number(min_sum), Number(max_sum),
      Number(duration_months) || 12, coverage || '');
  res.json(db.prepare('SELECT * FROM products WHERE id=?').get(info.lastInsertRowid));
}));

admin.patch('/products/:id/toggle', (req, res) => {
  db.prepare('UPDATE products SET active = 1 - active WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

admin.get('/customers', (req, res) => {
  res.json(db.prepare(`SELECT u.id,u.name,u.email,u.phone,u.created_at,
      (SELECT COUNT(*) FROM policies WHERE user_id=u.id) AS policies,
      (SELECT COUNT(*) FROM claims WHERE user_id=u.id) AS claims
    FROM users u WHERE role='customer' ORDER BY u.id DESC`).all());
});

// RAG: Policy Assistant + admin Knowledge Base (see rag/index.js)
app.use('/api', require('./rag').startRag());

app.use('/api/admin', admin);

// Serve the built React app in production (after `npm run build` in /client)
const dist = path.join(__dirname, '..', 'client', 'dist');
app.use(express.static(dist));
app.get(/^\/(?!api).*/, (req, res, next) =>
  res.sendFile(path.join(dist, 'index.html'), (err) => err && next()));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 API running on http://localhost:${PORT}`));
