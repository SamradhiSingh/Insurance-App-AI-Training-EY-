/**
 * STEP 3 - EMBED: turn text into vectors so similar meanings land close together.
 *
 * Two interchangeable providers (same interface: fit(texts), embed(text) -> number[]):
 *
 *  1. "minilm-384"  - a real neural sentence-embedding model (all-MiniLM-L6-v2) run
 *                     locally with @huggingface/transformers. Optional: enable with
 *                     `npm install @huggingface/transformers` in /server. The model
 *                     (~23 MB) downloads on first use.
 *  2. "tfidf-1024"  - built-in, zero-dependency fallback: TF-IDF weights hashed into a
 *                     1024-dim vector, plus an insurance synonym map so "knee surgery"
 *                     still finds "joint replacement". Always works, even offline.
 *
 * In production (see the architecture poster) this would be Amazon Bedrock embeddings.
 */

const STOP = new Set(('a an and are as at be been but by can could do does for from had has have how i if in into is it its ' +
  'me my of on or our should so than that the their them then there these they this to under up was we were what when ' +
  'where which while who will with would you your yours am any get got will shall per also only after before within').split(' '));

// Domain synonyms: each word also adds its "concept" tokens. Keeps the built-in
// embedder useful for real questions that don't use the policy's exact words.
const SYNONYMS = {
  knee: ['joint'], hip: ['joint'], surgery: ['operation', 'procedure'], operation: ['surgery'],
  pregnant: ['maternity'], pregnancy: ['maternity'], delivery: ['maternity', 'childbirth'], childbirth: ['maternity'],
  baby: ['newborn'], doctor: ['physician', 'consultant'], teeth: ['dental'], tooth: ['dental'], dentist: ['dental'],
  glasses: ['spectacles'], abroad: ['outside', 'india'], overseas: ['outside', 'india'], foreign: ['outside', 'india'],
  sugar: ['diabetes'], bp: ['hypertension'], preexisting: ['ped'], ped: ['preexisting'],
  cancel: ['cancellation', 'refund'], refund: ['cancellation'], copay: ['copayment'], deduct: ['deduction', 'payable'],
  deducted: ['deduction', 'payable'], cashless: ['network', 'preauthorisation'], reject: ['rejection', 'denied'],
  rejected: ['rejection', 'denied'], complaint: ['grievance', 'ombudsman'], port: ['portability'], switch: ['portability', 'move'],
  ayurveda: ['ayush'], homeopathy: ['ayush'], tax: ['gst', '80d'], room: ['rent'], hospitalised: ['hospitalisation'],
  hospitalized: ['hospitalisation'], admitted: ['admission', 'hospitalisation'], bike: ['two', 'wheeler'],
  scooter: ['two', 'wheeler'], car: ['own', 'damage'], died: ['death'], dies: ['death'], die: ['death'],
  wait: ['waiting'], covered: ['cover'], coverage: ['cover'], paperwork: ['documents'], docs: ['documents'],
  late: ['grace'], treated: ['treatment'], treat: ['treatment'], return: ['cancel', 'refund', 'free', 'look'],
  unhappy: ['free', 'look', 'cancel'], move: ['portability'], miss: ['grace'], missed: ['grace'], checkup: ['check'], drunk: ['alcohol'],
};

function normalise(text) {
  return text.toLowerCase()
    .replace(/pre[\s-]+existing/g, 'preexisting')
    .replace(/co[\s-]+pay(ment)?/g, 'copayment')
    .replace(/day[\s-]+care/g, 'daycare')
    .replace(/check[\s-]+up/g, 'checkup')
    .replace(/no[\s-]+claim/g, 'noclaim')
    .replace(/[^a-z0-9ऀ-ॿ]+/g, ' ');
}

function stem(w) {
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('es') && !w.endsWith('ses')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** words -> tokens (lower-case, no stop words, light stemming, synonyms added) */
function tokenize(text, { expand = true } = {}) {
  const out = [];
  for (const w of normalise(text).split(/\s+/)) {
    if (!w || STOP.has(w) || w.length < 2) continue;
    out.push(stem(w));
    if (expand && SYNONYMS[w]) out.push(...SYNONYMS[w]);
  }
  return out;
}

function hash(str, mod) { // FNV-1a
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % mod;
}

function l2(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

class TfidfEmbedder {
  constructor(state) {
    this.name = 'tfidf-1024';
    this.dims = 1024;
    this.idf = state?.idf || {};
    this.n = state?.n || 0;
  }
  /** learn inverse document frequency from the whole corpus */
  async fit(texts) {
    const df = {};
    texts.forEach((t) => new Set(tokenize(t)).forEach((tok) => { df[tok] = (df[tok] || 0) + 1; }));
    this.n = texts.length;
    this.idf = Object.fromEntries(Object.entries(df).map(([t, d]) => [t, Math.log(1 + (this.n - d + 0.5) / (d + 0.5))]));
  }
  state() { return { idf: this.idf, n: this.n }; }
  async embed(text) {
    const tf = {};
    tokenize(text).forEach((t) => { tf[t] = (tf[t] || 0) + 1; });
    const v = new Array(this.dims).fill(0);
    const unknownIdf = Math.log(1 + this.n);
    for (const [t, f] of Object.entries(tf)) {
      v[hash(t, this.dims)] += (1 + Math.log(f)) * (this.idf[t] ?? unknownIdf);
    }
    return l2(v).map((x) => Math.round(x * 1e5) / 1e5);
  }
}

class MiniLmEmbedder {
  constructor(extractor) { this.name = 'minilm-384'; this.dims = 384; this.extractor = extractor; }
  async fit() {}
  state() { return {}; }
  async embed(text) {
    const out = await this.extractor(text, { pooling: 'mean', normalize: true });
    return Array.from(out.data, (x) => Math.round(x * 1e5) / 1e5);
  }
}

/** Pick the best available embedder. EMBEDDINGS=tfidf forces the built-in one. */
async function createEmbedder(savedState) {
  if (process.env.EMBEDDINGS !== 'tfidf') {
    try {
      const { pipeline } = await import('@huggingface/transformers');
      const extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
      console.log('🧠 RAG embeddings: all-MiniLM-L6-v2 (neural, 384 dims)');
      return new MiniLmEmbedder(extractor);
    } catch (e) {
      if (process.env.EMBEDDINGS === 'minilm') console.warn('⚠️  MiniLM unavailable:', e.message);
    }
  }
  console.log('🧠 RAG embeddings: built-in TF-IDF (1024 dims). Run `npm i @huggingface/transformers` for neural embeddings.');
  return new TfidfEmbedder(savedState);
}

module.exports = { tokenize, createEmbedder };
