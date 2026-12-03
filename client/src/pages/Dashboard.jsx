import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, inr, fmtDate, TYPE_ICON } from '../api';
import { Badge } from '../App';

export default function Dashboard() {
  const [policies, setPolicies] = useState([]);
  const [claims, setClaims] = useState([]);

  useEffect(() => {
    api('/policies/my').then(setPolicies);
    api('/claims/my').then(setClaims);
  }, []);

  const active = policies.filter((p) => p.status === 'ACTIVE');
  const daysLeft = (d) => Math.ceil((new Date(d) - new Date()) / 86400000);
  const renewSoon = active.filter((p) => daysLeft(p.end_date) <= 30);

  return (
    <>
      <h2>My Dashboard</h2>
      <div className="stats">
        <div className="stat"><span>{active.length}</span>Active policies</div>
        <div className="stat"><span>{inr(active.reduce((s, p) => s + p.sum_insured, 0))}</span>Total cover</div>
        <div className="stat"><span>{claims.filter((c) => !['SETTLED', 'REJECTED'].includes(c.status)).length}</span>Open claims</div>
      </div>

      {renewSoon.map((p) => (
        <div className="alert" key={p.id}>
          ⏰ <b>{p.product_name}</b> expires in {daysLeft(p.end_date)} days. <Link to={`/policies/${p.id}`}>Renew now</Link>
        </div>
      ))}

      <div className="card">
        <div className="row between"><h3>My policies</h3><Link to="/" className="btn btn-sm">+ Buy new</Link></div>
        {policies.length === 0 ? <p className="muted">No policies yet. <Link to="/">Browse plans</Link></p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Policy</th><th>Plan</th><th>Cover</th><th>Premium</th><th>Valid till</th><th>Status</th></tr></thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/policies/${p.id}`}>{p.policy_number}</Link></td>
                  <td>{TYPE_ICON[p.type]} {p.product_name}</td>
                  <td>{inr(p.sum_insured)}</td>
                  <td>{inr(p.premium)}</td>
                  <td>{fmtDate(p.end_date)}</td>
                  <td><Badge status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>

      <div className="card">
        <h3>My claims</h3>
        {claims.length === 0 ? <p className="muted">No claims filed. Open an active policy to file one.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Claim</th><th>Policy</th><th>Amount</th><th>Filed on</th><th>Status</th></tr></thead>
            <tbody>
              {claims.map((c) => (
                <tr key={c.id}>
                  <td><Link to={`/claims/${c.id}`}>{c.claim_number}</Link></td>
                  <td>{c.policy_number}</td>
                  <td>{inr(c.amount)}</td>
                  <td>{fmtDate(c.created_at)}</td>
                  <td><Badge status={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
