import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { api, inr, TYPE_ICON } from '../api';
import { useAuth } from '../App';

export default function PlanDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [sumInsured, setSumInsured] = useState('');
  const [details, setDetails] = useState({ age: '', members: 1, smoker: false, vehicleAge: 0, registrationNumber: '', vehicleModel: '' });
  const [nominee, setNominee] = useState({ name: '', relation: '' });
  const [quote, setQuote] = useState(null);
  const [payMethod, setPayMethod] = useState('UPI');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/products/${id}`).then((p) => { setPlan(p); setSumInsured(p.min_sum); });
  }, [id]);

  if (!plan) return <p>Loading…</p>;
  const set = (k) => (e) => {
    setDetails({ ...details, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
    setQuote(null);
  };

  const getQuote = async (e) => {
    e.preventDefault();
    setError('');
    try {
      setQuote(await api(`/products/${id}/quote`, { method: 'POST', body: { sumInsured, details } }));
    } catch (err) { setError(err.message); }
  };

  const buy = async () => {
    if (!user) return navigate('/login');
    setBusy(true); setError('');
    try {
      const policy = await api('/policies', {
        method: 'POST',
        body: { productId: plan.id, sumInsured, details, nomineeName: nominee.name, nomineeRelation: nominee.relation, paymentMethod: payMethod },
      });
      navigate(`/policies/${policy.id}`);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="two-col">
      <div className="card">
        <div className="plan-type">{TYPE_ICON[plan.type]} {plan.type}</div>
        <h2>{plan.name}</h2>
        <p className="muted">{plan.description}</p>
        <h4>What's covered</h4>
        <ul className="ticks">{plan.coverage.split(',').map((c) => <li key={c}>{c}</li>)}</ul>
        <p className="small">Term: {plan.duration_months} months · Cover {inr(plan.min_sum)} – {inr(plan.max_sum)}</p>
        <Link to={`/assistant?plan=${plan.id}`} className="btn btn-outline btn-sm">💬 Ask a question about this plan</Link>
      </div>

      <div className="card">
        <h3>Premium calculator</h3>
        <form onSubmit={getQuote} className="form">
          <label>Sum insured (₹)
            <input type="number" value={sumInsured} min={plan.min_sum} max={plan.max_sum} step="10000"
              onChange={(e) => { setSumInsured(e.target.value); setQuote(null); }} required />
          </label>

          {(plan.type === 'health' || plan.type === 'life') && (
            <>
              <label>Age of eldest member<input type="number" value={details.age} onChange={set('age')} required /></label>
              {plan.type === 'health' && (
                <label>Members covered
                  <select value={details.members} onChange={set('members')}>
                    {[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}
                  </select>
                </label>
              )}
              <label className="check"><input type="checkbox" checked={details.smoker} onChange={set('smoker')} /> Smoker / tobacco user</label>
            </>
          )}

          {plan.type === 'vehicle' && (
            <>
              <label>Registration number<input value={details.registrationNumber} onChange={set('registrationNumber')} placeholder="MH12AB1234" required /></label>
              <label>Make & model<input value={details.vehicleModel} onChange={set('vehicleModel')} placeholder="Hyundai i20" /></label>
              <label>Vehicle age (years)<input type="number" value={details.vehicleAge} onChange={set('vehicleAge')} min="0" max="15" /></label>
            </>
          )}
          <button className="btn btn-outline">Calculate premium</button>
        </form>

        {error && <p className="error">{error}</p>}

        {quote && (
          <div className="quote">
            <div className="quote-total">{inr(quote.totalPremium)} <span className="small">{quote.note}</span></div>
            <div className="small">
              {quote.gstRate > 0
                ? <>Base {inr(quote.basePremium)} + GST {quote.gstRate * 100}% {inr(quote.gst)}</>
                : <>No GST: individual health &amp; life policies are GST-exempt</>}
            </div>
            <ul className="small">{quote.breakdown.map((b) => <li key={b}>{b}</li>)}</ul>

            <h4>Nominee {plan.type === 'life' ? '(required)' : '(optional)'}</h4>
            <div className="row">
              <input placeholder="Nominee name" value={nominee.name} onChange={(e) => setNominee({ ...nominee, name: e.target.value })} />
              <input placeholder="Relation" value={nominee.relation} onChange={(e) => setNominee({ ...nominee, relation: e.target.value })} />
            </div>

            <h4>Payment method</h4>
            <div className="row">
              {['UPI', 'Card', 'Net Banking'].map((m) => (
                <label key={m} className="check"><input type="radio" checked={payMethod === m} onChange={() => setPayMethod(m)} /> {m}</label>
              ))}
            </div>
            <button className="btn btn-block" onClick={buy} disabled={busy}>
              {busy ? 'Processing…' : user ? `Pay ${inr(quote.totalPremium)} & buy` : 'Login to buy'}
            </button>
            <p className="small muted">Demo payment: no real money is charged. {!user && <Link to="/register">Create an account</Link>}</p>
          </div>
        )}
      </div>
    </div>
  );
}
