/**
 * STEP 5 - RETRIEVE: hybrid search = vector similarity + BM25 keyword score.
 *
 *  - Vector search finds clauses with similar MEANING ("knee surgery" ~ "joint replacement").
 *  - BM25 finds clauses with the same important WORDS (good for exact terms like "80D").
 *  - Both scores are normalised to 0..1 and blended. Results are filtered to the
 *    patient's own plan (plus general documents) so one plan's rules never answer
 *    a question about another plan.
 */
const { tokenize } = require('./embedder');
const store = require('./store');

const VECTOR_WEIGHT = 0.65;
const KEYWORD_WEIGHT = 0.35;
const MIN_SCORE = 0.12; // below this the question is probably not covered by the documents

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

function bm25Scores(queryTokens, docs, k1 = 1.2, b = 0.75) {
  const N = docs.length;
  const avgdl = docs.reduce((s, d) => s + d.length, 0) / (N || 1);
  const df = {};
  docs.forEach((d) => new Set(d).forEach((t) => { df[t] = (df[t] || 0) + 1; }));
  const q = [...new Set(queryTokens)];
  return docs.map((d) => {
    const tf = {};
    d.forEach((t) => { tf[t] = (tf[t] || 0) + 1; });
    return q.reduce((s, t) => {
      if (!tf[t]) return s;
      const idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5));
      return s + idf * ((tf[t] * (k1 + 1)) / (tf[t] + k1 * (1 - b + (b * d.length) / avgdl)));
    }, 0);
  });
}

async function retrieve(embedder, question, { planId = null, k = 4 } = {}) {
  const t0 = Date.now();
  const candidates = store.chunksForPlan(planId).filter((c) => c.embedding);
  if (!candidates.length) return { results: [], candidates: 0, ms: 0 };

  const qVec = await embedder.embed(question);
  const qTok = tokenize(question);
  const vec = candidates.map((c) => Math.max(0, dot(qVec, JSON.parse(c.embedding))));
  const kw = bm25Scores(qTok, candidates.map((c) => JSON.parse(c.tokens)));
  const maxV = Math.max(...vec) || 1;
  const maxK = Math.max(...kw) || 1;

  const scored = candidates.map((c, i) => {
    const vectorScore = vec[i];
    const keywordScore = kw[i] / maxK;
    let hybrid = VECTOR_WEIGHT * (vec[i] / maxV) + KEYWORD_WEIGHT * keywordScore;
    // small re-rank boost: a clause from the patient's own plan beats a general one
    if (planId && c.plan_ids.includes(`,${planId},`)) hybrid += 0.03;
    return {
      id: c.id, docTitle: c.doc_title, section: c.section, clause: c.clause, text: c.text,
      vectorScore: +vectorScore.toFixed(3), keywordScore: +keywordScore.toFixed(3), score: +hybrid.toFixed(3),
    };
  }).sort((a, b) => b.score - a.score);

  // confidence = how strong the best match really is (not just relative to others)
  const top = scored[0];
  const confidence = +(top.vectorScore * 0.7 + (kw[candidates.findIndex((c) => c.id === top.id)] > 0 ? 0.3 : 0)).toFixed(3);
  return {
    results: scored.slice(0, k).filter((r) => r.score >= 0.35 * top.score),
    all: scored,
    candidates: candidates.length,
    confidence,
    found: confidence >= MIN_SCORE,
    ms: Date.now() - t0,
  };
}

module.exports = { retrieve };
