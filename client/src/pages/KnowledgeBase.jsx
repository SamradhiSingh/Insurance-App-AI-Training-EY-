import { Fragment, useEffect, useState } from 'react';
import { api, fmtDate } from '../api';

const STEPS = [
  ['Ingest', 'Policy docs (.md, .txt, .pdf)'],
  ['Process', 'Split by clause, keep section'],
  ['Embed', 'Text → vector'],
  ['Store', 'Chunks + vectors (SQLite)'],
  ['Retrieve', 'Vector + BM25, plan filter'],
  ['Generate', 'Answer with [n] citations'],
];

async function uploadDoc(file, title, planIds) {
  const form = new FormData();
  form.append('file', file);
  form.append('title', title);
  form.append('planIds', planIds);
  const res = await fetch('/api/admin/rag/documents', {
    method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }, body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data;
}

export default function KnowledgeBase() {
  const [status, setStatus] = useState(null);
  const [docs, setDocs] = useState([]);
  const [products, setProducts] = useState([]);
  const [openDoc, setOpenDoc] = useState(null);
  const [chunks, setChunks] = useState([]);
  const [msg, setMsg] = useState({});
  const [busy, setBusy] = useState('');
  const [up, setUp] = useState({ file: null, title: '', planIds: 'general' });
  const [dbg, setDbg] = useState({ question: 'Is knee replacement covered?', planId: '1' });
  const [dbgRes, setDbgRes] = useState(null);
  const [queries, setQueries] = useState([]);

  const load = () => {
    api('/admin/rag/status').then(setStatus);
    api('/admin/rag/documents').then(setDocs);
    api('/admin/rag/queries').then(setQueries);
  };
  useEffect(() => { load(); api('/products').then(setProducts); }, []);

  const run = async (label, fn) => {
    setBusy(label); setMsg({});
    try { await fn(); } catch (e) { setMsg({ error: e.message }); } finally { setBusy(''); }
  };
  const showChunks = (id) => run('chunks', async () => {
    if (openDoc === id) { setOpenDoc(null); return; }
    setChunks(await api(`/admin/rag/documents/${id}/chunks`)); setOpenDoc(id);
  });
  const reindex = () => run('reindex', async () => {
    const r = await api('/admin/rag/reindex', { method: 'POST' });
    setMsg({ ok: `Re-embedded ${r.chunks} chunks in ${r.ms} ms.` }); load();
  });
  const remove = (d) => run('delete', async () => {
    if (!confirm(`Remove "${d.title}" from the knowledge base?`)) return;
    await api(`/admin/rag/documents/${d.id}`, { method: 'DELETE' }); setMsg({ ok: 'Document removed and index rebuilt.' }); load();
  });
  const doUpload = (e) => { e.preventDefault(); run('upload', async () => {
    const r = await uploadDoc(up.file, up.title, up.planIds);
    setMsg({ ok: `Added ${r.chunks} chunks. Index rebuilt.` }); setUp({ file: null, title: '', planIds: 'general' }); e.target.reset(); load();
  }); };
  const debug = (e) => { e.preventDefault(); run('search', async () => {
    setDbgRes(await api('/admin/rag/search', { method: 'POST', body: { question: dbg.question, planId: dbg.planId || null } }));
  }); };

  const planLabel = (ids) => ids === ',general,' ? 'All plans'
    : ids.split(',').filter(Boolean).map((id) => products.find((p) => String(p.id) === id)?.name || `Plan ${id}`).join(', ');
  const helpfulPct = status && status.helpful + status.notHelpful ? Math.round((status.helpful / (status.helpful + status.notHelpful)) * 100) + '%' : '—';

  return (
    <>
      <div className="card">
        <h3>RAG pipeline</h3>
        <div className="pipeline">
          {STEPS.map(([name, line], i) => (
            <div key={name} className="pstep"><b><span className="num">{i + 1}</span>{name}</b><span className="small muted">{line}</span></div>
          ))}
        </div>
      </div>

      {status && (
        <div className="stats">
          <div className="stat"><span>{status.documents}</span>Documents</div>
          <div className="stat"><span>{status.chunks}</span>Chunks</div>
          <div className="stat"><span style={{ fontSize: 16 }}>{status.embedder}</span>Embedding model</div>
          <div className="stat"><span style={{ fontSize: 16 }}>{status.generator}</span>Answer generator</div>
          <div className="stat"><span>{status.queries}</span>Questions asked</div>
          <div className="stat"><span>{helpfulPct}</span>Rated helpful</div>
        </div>
      )}
      {msg.error && <p className="error">{msg.error}</p>}
      {msg.ok && <p className="success">{msg.ok}</p>}

      <div className="card">
        <div className="row between">
          <h3>Documents</h3>
          <button className="btn btn-outline btn-sm" onClick={reindex} disabled={!!busy}>{busy === 'reindex' ? 'Re-indexing…' : 'Re-index all'}</button>
        </div>
        <div className="table-wrap"><table>
          <thead><tr><th>Title</th><th>Applies to</th><th>Source</th><th>Chunks</th><th>Added</th><th></th></tr></thead>
          <tbody>
            {docs.map((d) => (
              <Fragment key={d.id}>
                <tr>
                  <td><b>{d.title}</b><div className="small muted">{d.filename}</div></td>
                  <td className="small">{planLabel(d.plan_ids)}</td>
                  <td><span className="badge">{d.source}</span></td>
                  <td>{d.chunk_count}</td>
                  <td className="small">{fmtDate(d.created_at)}</td>
                  <td><div className="row">
                    <button className="btn btn-outline btn-sm" onClick={() => showChunks(d.id)}>{openDoc === d.id ? 'Hide' : 'View'} chunks</button>
                    <button className="btn btn-danger btn-sm" onClick={() => remove(d)} disabled={!!busy}>Remove</button>
                  </div></td>
                </tr>
                {openDoc === d.id && (
                  <tr><td colSpan="6">
                    <div className="chunk-list">
                      {chunks.map((c) => (
                        <div key={c.id} className="chunk">
                          <div className="small muted">#{c.idx + 1} · {c.section}{c.clause && ` › ${c.clause}`} · {c.text.length} chars</div>
                          <div>{c.text}</div>
                          <div className="tokens">{c.tokens.slice(0, 24).map((t, i) => <code key={i}>{t}</code>)}{c.tokens.length > 24 && <span className="small muted"> +{c.tokens.length - 24}</span>}</div>
                        </div>
                      ))}
                    </div>
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table></div>

        <form className="form grid-form" onSubmit={doUpload} style={{ marginTop: 16 }}>
          <label>Document (.pdf, .md, .txt)<input type="file" accept=".pdf,.md,.txt" onChange={(e) => setUp({ ...up, file: e.target.files[0] })} required /></label>
          <label>Title<input value={up.title} onChange={(e) => setUp({ ...up, title: e.target.value })} placeholder="e.g. Maternity Add-on wording" /></label>
          <label>Applies to
            <select value={up.planIds} onChange={(e) => setUp({ ...up, planIds: e.target.value })}>
              <option value="general">All plans</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <button className="btn" disabled={!!busy}>{busy === 'upload' ? 'Ingesting…' : 'Add to knowledge base'}</button>
        </form>
      </div>

      <div className="card">
        <h3>Retrieval debugger</h3>
        <p className="small muted">See exactly which clauses are found for a question and why: vector (meaning) score, keyword (BM25) score, and the blended score used for ranking.</p>
        <form className="row" onSubmit={debug}>
          <input style={{ flex: 1, minWidth: 260 }} value={dbg.question} onChange={(e) => setDbg({ ...dbg, question: e.target.value })} aria-label="Test question" />
          <select value={dbg.planId} onChange={(e) => setDbg({ ...dbg, planId: e.target.value })} aria-label="Plan filter">
            <option value="">All documents</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="btn" disabled={!!busy}>Search</button>
        </form>
        {dbgRes && (
          <>
            <p className="small" style={{ marginTop: 12 }}>
              Query tokens: {dbgRes.queryTokens.map((t, i) => <code key={i}>{t}</code>)}<br />
              Searched {dbgRes.candidates} chunks in {dbgRes.ms} ms · confidence {dbgRes.confidence} {dbgRes.found ? '✓ answerable' : '✗ below threshold → assistant will decline'}
            </p>
            <div className="table-wrap"><table>
              <thead><tr><th>#</th><th>Clause</th><th>Vector</th><th>Keyword</th><th>Hybrid</th></tr></thead>
              <tbody>
                {dbgRes.results.map((r, i) => (
                  <tr key={r.id}>
                    <td>{i + 1}</td>
                    <td className="small"><b>{r.docTitle.replace(' - Policy Wording', '')} › {r.clause || r.section}</b><div className="muted">{r.text.slice(0, 140)}{r.text.length > 140 ? '…' : ''}</div></td>
                    <td><Bar v={r.vectorScore} /></td>
                    <td><Bar v={r.keywordScore} /></td>
                    <td><Bar v={Math.min(r.score, 1)} label={r.score} strong /></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </>
        )}
      </div>

      <div className="card">
        <h3>Recent questions</h3>
        {queries.length === 0 ? <p className="muted">No questions yet. Ask one in the Policy Assistant.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Question</th><th>Plan</th><th>User</th><th>Mode</th><th>Confidence</th><th>Time</th><th>Feedback</th></tr></thead>
            <tbody>
              {queries.map((q) => (
                <tr key={q.id}>
                  <td className="small">{q.question}</td>
                  <td className="small">{q.plan_name || '—'}</td>
                  <td className="small">{q.user_name || 'Guest'}</td>
                  <td><span className="badge">{q.mode}</span></td>
                  <td>{q.top_score?.toFixed(2)}</td>
                  <td className="small">{q.latency_ms} ms</td>
                  <td>{q.helpful === 1 ? '👍' : q.helpful === 0 ? '👎' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}

function Bar({ v, label, strong }) {
  return (
    <div className="mini-bar" title={String(label ?? v)}>
      <div style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%`, opacity: strong ? 1 : 0.55 }} />
      <span>{label ?? v}</span>
    </div>
  );
}
