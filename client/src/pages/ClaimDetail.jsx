import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, inr, fmtDate, uploadFiles, openDocument, DOC_TYPES, fileSize } from '../api';
import { useAuth, Badge } from '../App';

const STEPS = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'SETTLED'];

export default function ClaimDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [c, setC] = useState(null);
  const [files, setFiles] = useState([]);
  const [docType, setDocType] = useState('bill');
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [busy, setBusy] = useState(false);

  const load = () => api(`/claims/${id}`).then(setC);
  useEffect(() => { load(); }, [id]);
  if (!c) return <p>Loading…</p>;

  const closed = ['SETTLED', 'REJECTED'].includes(c.status);
  const docLabel = Object.fromEntries(DOC_TYPES);

  const upload = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg({});
    try {
      const r = await uploadFiles(`/claims/${c.id}/documents`, files, { docType });
      setMsg({ ok: `${r.uploaded} file(s) uploaded.` });
      setFiles([]); e.target.reset(); load();
    } catch (err) { setMsg({ error: err.message }); } finally { setBusy(false); }
  };
  const view = (docId) => openDocument(docId).catch((err) => setMsg({ error: err.message }));

  const rejected = c.status === 'REJECTED';
  const reached = STEPS.indexOf(c.status);

  return (
    <>
      <Link to={user.role === 'admin' ? '/admin' : '/dashboard'}>← Back</Link>
      <div className="card">
        <div className="row between">
          <h2>Claim {c.claim_number}</h2>
          <Badge status={c.status} />
        </div>

        {/* Progress tracker */}
        <div className="steps">
          {STEPS.map((s, i) => (
            <div key={s} className={`step ${i <= reached ? 'done' : ''} ${rejected && i === 1 ? 'fail' : ''}`}>
              <div className="dot">{i <= reached ? '✓' : i + 1}</div>
              <div className="small">{rejected && i === 1 ? 'REJECTED' : s.replace('_', ' ')}</div>
            </div>
          ))}
        </div>

        <div className="kv">
          <div><span>Policy</span>{c.policy_number} · {c.product_name}</div>
          <div><span>Claimed amount</span>{inr(c.amount)}</div>
          <div><span>Approved amount</span>{c.approved_amount ? inr(c.approved_amount) : '—'}</div>
          <div><span>Incident date</span>{fmtDate(c.incident_date)}</div>
          <div><span>Filed on</span>{fmtDate(c.created_at)}</div>
          <div><span>Customer</span>{c.customer_name}</div>
        </div>
        <h4>Reason</h4>
        <p>{c.reason}</p>
      </div>

      <div className="card">
        <h3>Documents ({c.documents.length})</h3>
        {msg.error && <p className="error">{msg.error}</p>}
        {msg.ok && <p className="success">{msg.ok}</p>}
        {c.documents.length === 0 && <p className="muted">No documents uploaded yet.</p>}
        {c.documents.map((d) => (
          <div className="row between line" key={d.id}>
            <div>
              {d.mime_type === 'application/pdf' ? '📄' : '🖼️'} <b>{d.original_name}</b>
              <div className="small muted">{docLabel[d.doc_type]} · {fileSize(d.size)} · by {d.uploaded_by_name} on {fmtDate(d.uploaded_at)}</div>
            </div>
            <button className="btn btn-outline btn-sm" onClick={() => view(d.id)}>View</button>
          </div>
        ))}
        {!closed && (
          <form className="row" style={{ marginTop: 16 }} onSubmit={upload}>
            <select value={docType} onChange={(e) => setDocType(e.target.value)}>
              {DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFiles(e.target.files)} required />
            <button className="btn btn-sm" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
          </form>
        )}
      </div>

      <div className="card">
        <h3>Timeline</h3>
        <ul className="timeline">
          {c.history.map((h) => (
            <li key={h.id}>
              <Badge status={h.status} />
              <span className="small muted"> {new Date(h.changed_at + 'Z').toLocaleString('en-IN')} · by {h.changed_by_name}</span>
              {h.note && <div>{h.note}</div>}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
