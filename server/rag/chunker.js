/**
 * STEP 2 - PROCESS: turn a document into clause-sized chunks.
 *
 * Policy wordings are numbered ("4.2 Specific illness ..."), so we split on clause
 * numbers. Each chunk keeps its "address" (document > section > clause) so answers
 * can cite exactly where they came from. Documents without numbering fall back to
 * paragraph packing with overlap.
 */

const MAX_CHARS = 900;   // longest chunk we keep before splitting further
const PACK_CHARS = 700;  // target size when packing un-numbered paragraphs

// "---\nkey: value\n---" header at the top of a .md file
function parseFrontmatter(text) {
  const m = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  m[1].split('\n').forEach((line) => {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  });
  return { meta, body: text.slice(m[0].length) };
}

const CLAUSE_RE = /^(\d+(?:\.\d+)+)\s+(.*)$/; // "4.2 text..."

function splitLong(text, maxChars = MAX_CHARS) {
  if (text.length <= maxChars) return [text];
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) || [text];
  const parts = [];
  let cur = '';
  let last = '';
  for (const s of sentences) {
    if ((cur + s).length > maxChars && cur) {
      parts.push(cur.trim());
      cur = last; // overlap: repeat the previous sentence so context isn't lost
    }
    cur += s;
    last = s;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function chunkDocument(body) {
  const lines = body.replace(/\r/g, '').split('\n');
  let section = '';
  const units = []; // {section, clause, text}
  let cur = null;
  const flush = () => {
    if (cur && cur.text.trim()) units.push({ ...cur, text: cur.text.trim() });
    cur = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (cur && !cur.clause) flush(); continue; }
    if (line.startsWith('# ')) continue;                 // document title
    if (/^#{2,6}\s/.test(line)) {                         // section heading
      flush();
      section = line.replace(/^#+\s*/, '');
      continue;
    }
    // "2. Waiting period" on its own line (common in PDFs) is a section heading
    if (/^\d+\.\s+[A-Z][^.]{0,60}$/.test(line)) {
      flush();
      section = line;
      continue;
    }
    const m = line.match(CLAUSE_RE);
    if (m) {
      flush();
      cur = { section, clause: m[1], text: m[2] };
    } else if (cur) {
      cur.text += ' ' + line;
    } else {
      cur = { section, clause: '', text: line };
    }
  }
  flush();

  const numbered = units.some((u) => u.clause);
  let chunks;
  if (numbered) {
    chunks = units.flatMap((u) => splitLong(u.text).map((text) => ({ section: u.section, clause: u.clause, text })));
  } else {
    // pack paragraphs into ~700-char chunks, carrying the last paragraph over (overlap)
    chunks = [];
    let buf = [];
    let len = 0;
    let sec = '';
    for (const u of units) {
      if (len + u.text.length > PACK_CHARS && buf.length) {
        chunks.push({ section: sec, clause: '', text: buf.join(' ') });
        buf = [buf[buf.length - 1]];
        len = buf[0].length;
      }
      if (!buf.length) sec = u.section;
      buf.push(u.text);
      len += u.text.length;
    }
    if (buf.length) chunks.push({ section: sec, clause: '', text: buf.join(' ') });
    chunks = chunks.flatMap((c) => splitLong(c.text).map((text) => ({ ...c, text })));
  }
  // drop boilerplate-only chunks (e.g. the "SAMPLE DOCUMENT" notice)
  return chunks.filter((c) => c.text.length > 12 && !/^SAMPLE (POLICY WORDING|DOCUMENT)/.test(c.text));
}

module.exports = { parseFrontmatter, chunkDocument };
