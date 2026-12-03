/**
 * STEP 4 - STORE: the vector store. Here it's SQLite (embeddings saved as JSON);
 * in production the same tables live in PostgreSQL with the pgvector extension.
 */
const db = require('../db');

db.exec(`
CREATE TABLE IF NOT EXISTS rag_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  filename TEXT,
  plan_ids TEXT NOT NULL DEFAULT ',general,',  -- e.g. ',1,' or ',3,4,5,' or ',general,'
  source TEXT NOT NULL DEFAULT 'seed',          -- seed | upload
  chars INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS rag_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id INTEGER NOT NULL REFERENCES rag_documents(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  section TEXT,
  clause TEXT,
  text TEXT NOT NULL,
  tokens TEXT NOT NULL,      -- JSON array, used by BM25 keyword search
  embedding TEXT             -- JSON array of floats (the vector)
);
CREATE TABLE IF NOT EXISTS rag_meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS rag_queries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  question TEXT NOT NULL,
  plan_id INTEGER,
  mode TEXT,
  chunk_ids TEXT,
  top_score REAL,
  latency_ms INTEGER,
  helpful INTEGER,          -- 1 = thumbs up, 0 = thumbs down, NULL = no feedback
  created_at TEXT DEFAULT (datetime('now'))
);
`);

const getMeta = (k) => {
  const r = db.prepare('SELECT value FROM rag_meta WHERE key=?').get(k);
  return r ? JSON.parse(r.value) : null;
};
const setMeta = (k, v) =>
  db.prepare('INSERT INTO rag_meta (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(v));

function addDocument({ title, filename, planIds, source, chars }) {
  return Number(db.prepare('INSERT INTO rag_documents (title,filename,plan_ids,source,chars) VALUES (?,?,?,?,?)')
    .run(title, filename || null, planIds, source, chars).lastInsertRowid);
}

function addChunks(docId, chunks) {
  const ins = db.prepare('INSERT INTO rag_chunks (doc_id,idx,section,clause,text,tokens) VALUES (?,?,?,?,?,?)');
  db.transaction(() => chunks.forEach((c, i) => ins.run(docId, i, c.section, c.clause, c.text, JSON.stringify(c.tokens))))();
}

const allChunks = () => db.prepare(`SELECT c.*, d.title AS doc_title, d.plan_ids FROM rag_chunks c
  JOIN rag_documents d ON d.id=c.doc_id ORDER BY c.doc_id, c.idx`).all();

/** Chunks a question about this plan may use: the plan's own docs + general docs. */
function chunksForPlan(planId) {
  if (!planId) return allChunks();
  return db.prepare(`SELECT c.*, d.title AS doc_title, d.plan_ids FROM rag_chunks c
    JOIN rag_documents d ON d.id=c.doc_id
    WHERE d.plan_ids LIKE ? OR d.plan_ids LIKE '%,general,%' ORDER BY c.doc_id, c.idx`).all(`%,${planId},%`);
}

const setEmbedding = db.prepare('UPDATE rag_chunks SET embedding=? WHERE id=?');

module.exports = { db, getMeta, setMeta, addDocument, addChunks, allChunks, chunksForPlan, setEmbedding };
