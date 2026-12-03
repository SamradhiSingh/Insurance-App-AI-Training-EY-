import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, inr, fmtDate, TYPE_ICON, uploadFiles, DOC_TYPES } from '../api';
import { useAuth, Badge } from '../App';

export default function PolicyDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [p, setP] = useState(null);
  const [showClaim, setShowClaim] = useState(false);
  const [claim, setClaim] = useState({ amount: '', incidentDate: '', reason: '' });
  const [files, setFiles] = useState([]);
  const [docType, setDocType] = useState('bill');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ error: '', ok: '' });

  const load = () => api(`/policies/${id}`).then(setP).catch((e) => setMsg({ error: e.message }));
  useEffect(() => { load(); }, [id]);

  if (!p) return <p>{msg.error || 'Loading…'}</p>;
  const details = JSON.parse(p.details || '{}');
  const isOwner = user.role === 'customer';
  const daysLeft = p.end_date ? Math.ceil((new Date(p.end_date) - new Date()) / 86400000) : null;

  const fileClaim = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await api('/claims', { method: 'POST', body: { policyId: p.id, ...claim } });
      let note = '';
      if (files.length) {
        try { await uploadFiles(`/claims/${created.id}/documents`, files, { docType }); }
        catch (upErr) { note = ` But the documents failed to upload (${upErr.message}). Open the claim to try again.`; }
      }
      setMsg({ ok: 'Claim submitted! You can track it below.' + note });
      setShowClaim(false); setClaim({ amount: '', incidentDate: '', reason: '' }); setFiles([]);
      load();
    } catch (err) { setMsg({ error: err.message }); } finally { setBusy(false); }
  };

  const renew = async () => {
    if (!confirm(`Pay ${inr(p.premium)} to renew this policy?`)) return;
    try { await api(`/policies/${p.id}/renew`, { method: 'POST', body: { paymentMethod: 'UPI' } }); setMsg({ ok: 'Policy renewed!' }); load(); }
    catch (err) { setMsg({ error: err.message }); }
  };

  return (
    <>
      <div className="row between no-print">
        <Link to={isOwner ? '/dashboard' : '/admin'}>← Back</Link>
        <div className="row">
          {isOwner && <Link to={`/assistant?policy=${p.id}`} className="btn btn-outline btn-sm">💬 Ask about this policy</Link>}
          {p.status === 'ACTIVE' && <button className="btn btn-outline btn-sm" onClick={() => window.print()}>⬇ Download certificate</button>}
          {isOwner && p.status === 'ACTIVE' && <button className="btn btn-sm" onClick={() => setShowClaim(!showClaim)}>File a claim</button>}
          {isOwner && (p.status === 'EXPIRED' || (p.status === 'ACTIVE' && daysLeft <= 30)) &&
            <button className="btn btn-sm" onClick={renew}>Renew policy</button>}
        </div>
      </div>

      {msg.error && <p className="error no-print">{msg.error}</p>}
      {msg.ok && <p className="success no-print">{msg.ok}</p>}
      {p.status === 'PENDING' && <div className="alert no-print">⏳ Payment received. Your policy is awaiting underwriter approval.</div>}
      {p.status === 'REJECTED' && <div className="alert alert-red no-print">Application rejected: {p.admin_note}. Your premium will be refunded.</div>}

      {showClaim && (
        <form className="card form no-print" onSubmit={fileClaim}>
          <h3>File a claim</h3>
          <label>Claim amount (₹)<input type="number" value={claim.amount} onChange={(e) => setClaim({ ...claim, amount: e.target.value })} required /></label>
          <label>Date of incident<input type="date" value={claim.incidentDate} onChange={(e) => setClaim({ ...claim, incidentDate: e.target.value })} required /></label>
          <label>What happened?<textarea rows="3" value={claim.reason} onChange={(e) => setClaim({ ...claim, reason: e.target.value })} required /></label>
          <label>Supporting documents (optional, PDF/JPG/PNG, up to 5 files, 5 MB each)
            <div className="row">
              <select value={docType} onChange={(e) => setDocType(e.target.value)}>
                {DOC_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFiles(e.target.files)} />
            </div>
          </label>
          <button className="btn" disabled={busy}>{busy ? 'Submitting…' : 'Submit claim'}</button>
        </form>
      )}

      {/* Printable policy certificate */}
      <div className="card certificate">
        <div className="row between">
          <div><div className="brand">🛡️ SecureLife Insurance</div><div className="small muted">Policy Certificate</div></div>
          <Badge status={p.status} />
        </div>
        <h2>{TYPE_ICON[p.type]} {p.product_name}</h2>
        <div className="kv">
          <div><span>Policy number</span>{p.policy_number}</div>
          <div><span>Policy holder</span>{p.customer_name}</div>
          <div><span>Email</span>{p.customer_email}</div>
          <div><span>Sum insured</span>{inr(p.sum_insured)}</div>
          <div><span>Premium paid</span>{inr(p.premium)}</div>
          <div><span>Period</span>{fmtDate(p.start_date)} to {fmtDate(p.end_date)}</div>
          {p.nominee_name && <div><span>Nominee</span>{p.nominee_name} ({p.nominee_relation || '—'})</div>}
          {details.age && <div><span>Age at entry</span>{details.age}</div>}
          {details.registrationNumber && <div><span>Vehicle</span>{details.vehicleModel} · {details.registrationNumber}</div>}
        </div>
        <h4>Coverage</h4>
        <ul className="ticks">{p.coverage.split(',').map((c) => <li key={c}>{c}</li>)}</ul>
      </div>

      <div className="two-col no-print">
        <div className="card">
          <h3>Payments</h3>
          {p.payments.map((pay) => (
            <div className="row between line" key={pay.id}>
              <div>{inr(pay.amount)} <span className="small muted">via {pay.method} · {pay.transaction_id}</span></div>
              <div className="small">{fmtDate(pay.paid_at)} <Badge status={pay.status} /></div>
            </div>
          ))}
        </div>
        <div className="card">
          <h3>Claims on this policy</h3>
          {p.claims.length === 0 ? <p className="muted">No claims.</p> : p.claims.map((c) => (
            <div className="row between line" key={c.id}>
              <Link to={`/claims/${c.id}`}>{c.claim_number}</Link>
              <div>{inr(c.amount)} <Badge status={c.status} /></div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
