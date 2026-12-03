import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, inr, fmtDate, TYPE_ICON } from '../api';
import { Badge } from '../App';
import KnowledgeBase from './KnowledgeBase';

const TABS = ['Overview', 'Policies', 'Claims', 'Products', 'Customers', 'Knowledge Base'];

export default function Admin() {
  const [tab, setTab] = useState('Overview');
  return (
    <>
      <h2>Admin Panel</h2>
      <div className="tabs">
        {TABS.map((t) => <button key={t} className={tab === t ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === 'Overview' && <Overview />}
      {tab === 'Policies' && <Policies />}
      {tab === 'Claims' && <Claims />}
      {tab === 'Products' && <Products />}
      {tab === 'Customers' && <Customers />}
      {tab === 'Knowledge Base' && <KnowledgeBase />}
    </>
  );
}

function Overview() {
  const [s, setS] = useState(null);
  useEffect(() => { api('/admin/stats').then(setS); }, []);
  if (!s) return <p>Loading…</p>;
  const maxPrem = Math.max(1, ...s.byType.map((t) => t.premium));
  const lossRatio = s.premiumCollected ? ((s.claimsPaid / s.premiumCollected) * 100).toFixed(1) : 0;
  return (
    <>
      <div className="stats">
        <div className="stat"><span>{s.customers}</span>Customers</div>
        <div className="stat"><span>{s.activePolicies}</span>Active policies</div>
        <div className="stat"><span>{s.pendingPolicies}</span>Pending approval</div>
        <div className="stat"><span>{inr(s.premiumCollected)}</span>Premium collected</div>
        <div className="stat"><span>{s.openClaims}</span>Open claims</div>
        <div className="stat"><span>{lossRatio}%</span>Claims ratio</div>
      </div>
      <div className="two-col">
        <div className="card">
          <h3>Premium by insurance type</h3>
          {s.byType.length === 0 && <p className="muted">No data yet.</p>}
          {s.byType.map((t) => (
            <div key={t.type} className="bar-row">
              <span>{TYPE_ICON[t.type]} {t.type} ({t.count})</span>
              <div className="bar"><div style={{ width: `${(t.premium / maxPrem) * 100}%` }} /></div>
              <span className="small">{inr(t.premium)}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h3>Claims by status</h3>
          {s.claimsByStatus.length === 0 && <p className="muted">No claims yet.</p>}
          {s.claimsByStatus.map((c) => (
            <div key={c.status} className="row between line"><Badge status={c.status} /><b>{c.count}</b></div>
          ))}
        </div>
      </div>
    </>
  );
}

function Policies() {
  const [status, setStatus] = useState('PENDING');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const load = () => api(`/admin/policies${status ? `?status=${status}` : ''}`).then(setRows);
  useEffect(() => { load(); }, [status]);

  const act = async (id, action) => {
    const note = action === 'reject' ? prompt('Reason for rejection?') : '';
    if (action === 'reject' && !note) return;
    try { await api(`/admin/policies/${id}`, { method: 'PATCH', body: { action, note } }); setError(''); load(); }
    catch (e) { setError(e.message); }
  };

  return (
    <div className="card">
      <div className="row between">
        <h3>Policies</h3>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>{['PENDING', 'ACTIVE', 'REJECTED', 'EXPIRED'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {rows.length === 0 ? <p className="muted">Nothing here.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Policy</th><th>Customer</th><th>Plan</th><th>Cover</th><th>Premium</th><th>Details</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows.map((p) => {
              const d = JSON.parse(p.details || '{}');
              return (
                <tr key={p.id}>
                  <td><Link to={`/policies/${p.id}`}>{p.policy_number}</Link></td>
                  <td>{p.customer_name}<div className="small muted">{p.customer_email}</div></td>
                  <td>{TYPE_ICON[p.type]} {p.product_name}</td>
                  <td>{inr(p.sum_insured)}</td>
                  <td>{inr(p.premium)}</td>
                  <td className="small">{d.age && `Age ${d.age}`}{d.smoker ? ', smoker' : ''}{d.registrationNumber && `${d.registrationNumber}, ${d.vehicleAge} yrs old`}</td>
                  <td><Badge status={p.status} /></td>
                  <td>{p.status === 'PENDING' && (
                    <div className="row">
                      <button className="btn btn-sm" onClick={() => act(p.id, 'approve')}>Approve</button>
                      <button className="btn btn-sm btn-danger" onClick={() => act(p.id, 'reject')}>Reject</button>
                    </div>
                  )}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

const NEXT = { SUBMITTED: ['UNDER_REVIEW', 'REJECTED'], UNDER_REVIEW: ['APPROVED', 'REJECTED'], APPROVED: ['SETTLED'] };

function Claims() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const load = () => api('/admin/claims').then(setRows);
  useEffect(() => { load(); }, []);

  const move = async (c, status) => {
    let body = { status };
    if (status === 'APPROVED') {
      const amt = prompt(`Approved amount (max ${c.amount})`, c.amount);
      if (!amt) return;
      body.approvedAmount = Number(amt);
    }
    if (status === 'REJECTED') {
      const note = prompt('Reason for rejection?');
      if (!note) return;
      body.note = note;
    }
    if (status === 'UNDER_REVIEW') body.note = 'Documents under verification';
    if (status === 'SETTLED') body.note = 'Amount transferred to customer bank account';
    try { await api(`/admin/claims/${c.id}`, { method: 'PATCH', body }); setError(''); load(); }
    catch (e) { setError(e.message); }
  };

  return (
    <div className="card">
      <h3>Claims</h3>
      {error && <p className="error">{error}</p>}
      {rows.length === 0 ? <p className="muted">No claims yet.</p> : (
        <div className="table-wrap"><table>
          <thead><tr><th>Claim</th><th>Customer</th><th>Policy</th><th>Amount</th><th>Reason</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td><Link to={`/claims/${c.id}`}>{c.claim_number}</Link><div className="small muted">{fmtDate(c.created_at)}</div></td>
                <td>{c.customer_name}</td>
                <td>{c.policy_number}</td>
                <td>{inr(c.amount)}{c.approved_amount && <div className="small muted">Approved {inr(c.approved_amount)}</div>}</td>
                <td className="small">{c.reason}{c.doc_count > 0 && <div className="muted">📎 {c.doc_count} document(s)</div>}</td>
                <td><Badge status={c.status} /></td>
                <td><div className="row">
                  {(NEXT[c.status] || []).map((s) => (
                    <button key={s} className={`btn btn-sm ${s === 'REJECTED' ? 'btn-danger' : ''}`} onClick={() => move(c, s)}>
                      {s === 'UNDER_REVIEW' ? 'Review' : s === 'APPROVED' ? 'Approve' : s === 'SETTLED' ? 'Settle' : 'Reject'}
                    </button>
                  ))}
                </div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </div>
  );
}

const EMPTY = { name: '', type: 'health', description: '', rate_per_thousand: '', min_sum: '', max_sum: '', duration_months: 12, coverage: '' };

function Products() {
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const load = () => api('/admin/products').then(setRows);
  useEffect(() => { load(); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    try { await api('/admin/products', { method: 'POST', body: form }); setForm(EMPTY); setShow(false); setError(''); load(); }
    catch (err) { setError(err.message); }
  };
  const toggle = async (id) => { await api(`/admin/products/${id}/toggle`, { method: 'PATCH' }); load(); };

  return (
    <div className="card">
      <div className="row between"><h3>Insurance products</h3><button className="btn btn-sm" onClick={() => setShow(!show)}>+ New product</button></div>
      {show && (
        <form className="form grid-form" onSubmit={save}>
          <label>Name<input value={form.name} onChange={set('name')} required /></label>
          <label>Type<select value={form.type} onChange={set('type')}><option>health</option><option>vehicle</option><option>life</option></select></label>
          <label>Rate per ₹1000 / yr<input type="number" step="0.1" value={form.rate_per_thousand} onChange={set('rate_per_thousand')} required /></label>
          <label>Min sum (₹)<input type="number" value={form.min_sum} onChange={set('min_sum')} required /></label>
          <label>Max sum (₹)<input type="number" value={form.max_sum} onChange={set('max_sum')} required /></label>
          <label>Term (months)<input type="number" value={form.duration_months} onChange={set('duration_months')} /></label>
          <label className="span2">Description<input value={form.description} onChange={set('description')} /></label>
          <label className="span2">Coverage (comma separated)<input value={form.coverage} onChange={set('coverage')} /></label>
          {error && <p className="error span2">{error}</p>}
          <button className="btn">Save product</button>
        </form>
      )}
      <div className="table-wrap"><table>
        <thead><tr><th>Name</th><th>Type</th><th>Rate</th><th>Cover range</th><th>Term</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td><td>{TYPE_ICON[p.type]} {p.type}</td><td>₹{p.rate_per_thousand}</td>
              <td>{inr(p.min_sum)} – {inr(p.max_sum)}</td><td>{p.duration_months} mo</td>
              <td><Badge status={p.active ? 'ACTIVE' : 'INACTIVE'} /></td>
              <td><button className="btn btn-sm btn-outline" onClick={() => toggle(p.id)}>{p.active ? 'Disable' : 'Enable'}</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}

function Customers() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  useEffect(() => { api('/admin/customers').then(setRows); }, []);
  const list = rows.filter((r) => (r.name + r.email).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="card">
      <div className="row between"><h3>Customers</h3><input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Joined</th><th>Policies</th><th>Claims</th></tr></thead>
        <tbody>
          {list.map((u) => (
            <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{u.phone || '—'}</td><td>{fmtDate(u.created_at)}</td><td>{u.policies}</td><td>{u.claims}</td></tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}
