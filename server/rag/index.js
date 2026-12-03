/**
 * RAG pipeline + API routes.
 *
 *   1 INGEST    ingestText() / seed docs in rag/docs, admin uploads (.md .txt .pdf)
 *   2 PROCESS   chunker.js  - split by clause, keep section + clause number
 *   3 EMBED     embedder.js - neural MiniLM or built-in TF-IDF
 *   4 STORE     store.js    - SQLite tables (pgvector in production)
 *   5 RETRIEVE  retriever.js - hybrid vector + BM25, filtered to the patient's plan
 *   6 GENERATE  generator.js - LLM or extractive answer with [n] citations + guardrails
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const multer = require('multer');
const store = require('./store');
const { parseFrontmatter, chunkDocument } = require('./chunker');
const { tokenize, createEmbedder } = require('./embedder');
const { retrieve } = require('./retriever');
const { generate, llmConfig } = require('./generator');
const { auth, adminOnly, optionalAuth } = require('../utils');

const DOCS_DIR = path.join(__dirname, 'docs');
let embedder = null;
let ready = null; // promise that resolves when the index is built

/* ---------------- 1 + 2: ingest and chunk ---------------- */
function normalisePlanIds(v) {
  const ids = String(v || 'general').split(',').map((s) => s.trim()).filter(Boolean);
  return `,${ids.join(',')},`;
}

function ingestText({ title, text, planIds, source, filename }) {
  const { meta, body } = parseFrontmatter(text);
  const chunks = chunkDocument(body).map((c) => ({
    ...c,
    tokens: tokenize(`${c.section} ${c.text}`),
  }));
  if (!chunks.length) throw new Error('No readable text found in this document');
  const docId = store.addDocument({
    title: meta.title || title,
    filename,
    planIds: normalisePlanIds(meta.plan_id || planIds),
    source,
    chars: body.length,
  });
  store.addChunks(docId, chunks);
  return { docId, chunks: chunks.length };
}

/* ---------------- 3 + 4: embed and store ---------------- */
// Text that gets embedded = its "address" + the clause, so context travels with it
const embedText = (c) => `${c.doc_title}. ${c.section}. ${c.text}`;

async function embedAll() {
  const chunks = store.allChunks();
  await embedder.fit(chunks.map(embedText)); // TF-IDF learns word weights from the corpus
  store.setMeta('embedder_state', embedder.state());
  for (const c of chunks) store.setEmbedding.run(JSON.stringify(await embedder.embed(embedText(c))), c.id);
  store.setMeta('embedder', embedder.name);
  store.setMeta('indexed_at', new Date().toISOString());
  return chunks.length;
}

async function init() {
  embedder = await createEmbedder(store.getMeta('embedder_state'));
  const docCount = store.db.prepare('SELECT COUNT(*) c FROM rag_documents').get().c;
  if (docCount === 0) {
    for (const f of fs.readdirSync(DOCS_DIR).filter((f) => /\.(md|txt)$/.test(f)).sort()) {
      ingestText({ title: f, text: fs.readFileSync(path.join(DOCS_DIR, f), 'utf8'), source: 'seed', filename: f });
    }
  }
  const missing = store.db.prepare('SELECT COUNT(*) c FROM rag_chunks WHERE embedding IS NULL').get().c;
  if (docCount === 0 || missing > 0 || store.getMeta('embedder') !== embedder.name) {
    const n = await embedAll();
    console.log(`📚 RAG index built: ${n} chunks`);
  }
}

/* ---------------- routes ---------------- */
const router = express.Router();
router.use(async (req, res, next) => {
  try { await ready; next(); } catch (e) { res.status(503).json({ error: 'Knowledge base failed to load: ' + e.message }); }
});
const h = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: e.message }));

// Patient-facing: ask a question (works logged-out for a plan, or logged-in for "my policy")
router.post('/assistant/ask', optionalAuth, h(async (req, res) => {
  const t0 = Date.now();
  const question = String(req.body.question || '').trim().slice(0, 500);
  if (question.length < 3) throw new Error('Please type a question');

  let planId = req.body.planId ? Number(req.body.planId) : null;
  let facts = null;
  let policy = null;
  if (req.body.policyId) {
    if (!req.user) return res.status(401).json({ error: 'Login required' });
    policy = store.db.prepare(`SELECT po.*, pr.name AS product_name FROM policies po
      JOIN products pr ON pr.id=po.product_id WHERE po.id=? AND po.user_id=?`).get(req.body.policyId, req.user.id);
    if (!policy) throw new Error('Policy not found');
    planId = policy.product_id;
    facts = [
      `Plan: ${policy.product_name}`,
      `Policy status: ${policy.status}`,
      `Sum insured: Rs ${policy.sum_insured}`,
      policy.start_date ? `First policy start date: ${policy.start_date}` : 'Policy not started yet (awaiting approval)',
      policy.end_date ? `Policy end date: ${policy.end_date}` : null,
      `Today's date: ${new Date().toISOString().slice(0, 10)}`,
    ].filter(Boolean).join('\n');
  }

  const retrieval = await retrieve(embedder, question, { planId, k: 4 });
  const out = await generate(question, retrieval, facts);
  const citations = out.mode === 'guardrail' ? [] : retrieval.results.map((r, i) => ({ n: i + 1, ...r }));
  const ms = Date.now() - t0;
  const logId = Number(store.db.prepare(`INSERT INTO rag_queries (user_id,question,plan_id,mode,chunk_ids,top_score,latency_ms)
    VALUES (?,?,?,?,?,?,?)`).run(req.user?.id ?? null, question, planId, out.mode,
    JSON.stringify(citations.map((c) => c.id)), retrieval.confidence ?? 0, ms).lastInsertRowid);

  res.json({
    queryId: logId, answer: out.answer, mode: out.mode, model: out.model || null, llmError: out.llmError || null,
    citations, plan: policy?.product_name || null, embedder: embedder.name, confidence: retrieval.confidence, latencyMs: ms,
  });
}));

router.post('/assistant/feedback', h((req, res) => {
  store.db.prepare('UPDATE rag_queries SET helpful=? WHERE id=?').run(req.body.helpful ? 1 : 0, req.body.queryId);
  res.json({ ok: true });
}));

/* ---- admin: knowledge base ---- */
const admin = express.Router();
admin.use(auth, adminOnly);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

admin.get('/status', (req, res) => {
  const one = (sql) => store.db.prepare(sql).get();
  const llm = llmConfig();
  res.json({
    embedder: embedder.name,
    generator: llm ? `${llm.provider}:${llm.model}` : 'extractive (no LLM key set)',
    documents: one('SELECT COUNT(*) c FROM rag_documents').c,
    chunks: one('SELECT COUNT(*) c FROM rag_chunks').c,
    indexedAt: store.getMeta('indexed_at'),
    queries: one('SELECT COUNT(*) c FROM rag_queries').c,
    helpful: one('SELECT COUNT(*) c FROM rag_queries WHERE helpful=1').c,
    notHelpful: one('SELECT COUNT(*) c FROM rag_queries WHERE helpful=0').c,
    avgLatencyMs: Math.round(one('SELECT COALESCE(AVG(latency_ms),0) a FROM rag_queries').a),
  });
});

admin.get('/documents', (req, res) => {
  res.json(store.db.prepare(`SELECT d.*, (SELECT COUNT(*) FROM rag_chunks WHERE doc_id=d.id) AS chunk_count
    FROM rag_documents d ORDER BY d.id`).all());
});

admin.get('/documents/:id/chunks', (req, res) => {
  res.json(store.db.prepare('SELECT id, idx, section, clause, text, tokens FROM rag_chunks WHERE doc_id=? ORDER BY idx')
    .all(req.params.id).map((c) => ({ ...c, tokens: JSON.parse(c.tokens) })));
});

admin.post('/documents', upload.single('file'), h(async (req, res) => {
  if (!req.file) throw new Error('Choose a file');
  const ext = path.extname(req.file.originalname).toLowerCase();
  let text;
  if (ext === '.pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(req.file.buffer));
    const { text: pages } = await extractText(pdf, { mergePages: false });
    text = pages.join('\n\n');
  } else if (['.md', '.txt'].includes(ext)) {
    text = req.file.buffer.toString('utf8');
  } else throw new Error('Upload a .pdf, .md or .txt file');
  const title = (req.body.title || req.file.originalname.replace(/\.[^.]+$/, '')).trim();
  const r = ingestText({ title, text, planIds: req.body.planIds || 'general', source: 'upload', filename: req.file.originalname });
  await embedAll();
  res.json({ ok: true, ...r });
}));

admin.delete('/documents/:id', h(async (req, res) => {
  store.db.prepare('DELETE FROM rag_chunks WHERE doc_id=?').run(req.params.id);
  store.db.prepare('DELETE FROM rag_documents WHERE id=?').run(req.params.id);
  await embedAll();
  res.json({ ok: true });
}));

admin.post('/reindex', h(async (req, res) => {
  const t0 = Date.now();
  const n = await embedAll();
  res.json({ ok: true, chunks: n, ms: Date.now() - t0 });
}));

// Retrieval debugger: shows every stage's scores - great for demos and tuning
admin.post('/search', h(async (req, res) => {
  const question = String(req.body.question || '').trim();
  if (!question) throw new Error('Type a question');
  const r = await retrieve(embedder, question, { planId: req.body.planId ? Number(req.body.planId) : null, k: 8 });
  res.json({
    queryTokens: tokenize(question), embedder: embedder.name, candidates: r.candidates, confidence: r.confidence,
    found: r.found, ms: r.ms, results: (r.all || []).slice(0, 8),
  });
}));

admin.get('/queries', (req, res) => {
  res.json(store.db.prepare(`SELECT q.*, u.name AS user_name, p.name AS plan_name FROM rag_queries q
    LEFT JOIN users u ON u.id=q.user_id LEFT JOIN products p ON p.id=q.plan_id ORDER BY q.id DESC LIMIT 50`).all());
});

router.use('/admin/rag', admin);

function startRag() {
  ready = init();
  ready.catch((e) => console.error('RAG init failed:', e));
  return router;
}

module.exports = { startRag };
