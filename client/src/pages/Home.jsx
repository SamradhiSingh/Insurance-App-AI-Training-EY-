import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, inr, TYPE_ICON } from '../api';

const TABS = [
  { key: '', label: 'All plans' },
  { key: 'health', label: '🏥 Health' },
  { key: 'vehicle', label: '🚗 Vehicle' },
  { key: 'life', label: '🛡️ Life' },
];

export default function Home() {
  const [type, setType] = useState('');
  const [products, setProducts] = useState([]);
  const [compare, setCompare] = useState([]);

  useEffect(() => {
    api(`/products${type ? `?type=${type}` : ''}`).then(setProducts);
  }, [type]);

  const toggleCompare = (p) =>
    setCompare((c) => (c.find((x) => x.id === p.id) ? c.filter((x) => x.id !== p.id) : c.length < 3 ? [...c, p] : c));

  return (
    <>
      <section className="hero">
        <h1>Insurance made simple.</h1>
        <p>Compare plans, get an instant quote, buy online and track your claims, all in one place.</p>
      </section>

      <div className="tabs">
        {TABS.map((t) => (
          <button key={t.key} className={type === t.key ? 'tab active' : 'tab'} onClick={() => setType(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid">
        {products.map((p) => (
          <div className="card plan" key={p.id}>
            <div className="plan-type">{TYPE_ICON[p.type]} {p.type}</div>
            <h3>{p.name}</h3>
            <p className="muted">{p.description}</p>
            <ul className="ticks">
              {p.coverage.split(',').slice(0, 3).map((c) => <li key={c}>{c}</li>)}
            </ul>
            <p className="small">Cover: {inr(p.min_sum)} – {inr(p.max_sum)}</p>
            <div className="row">
              <Link to={`/plans/${p.id}`} className="btn">Get quote</Link>
              <label className="small">
                <input type="checkbox" checked={!!compare.find((x) => x.id === p.id)} onChange={() => toggleCompare(p)} /> Compare
              </label>
            </div>
          </div>
        ))}
      </div>

      {compare.length > 1 && (
        <div className="card" style={{ marginTop: 24 }}>
          <h3>Compare plans</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th></th>{compare.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
              <tbody>
                <tr><td>Type</td>{compare.map((p) => <td key={p.id}>{p.type}</td>)}</tr>
                <tr><td>Rate / ₹1000 / yr</td>{compare.map((p) => <td key={p.id}>₹{p.rate_per_thousand}</td>)}</tr>
                <tr><td>Min cover</td>{compare.map((p) => <td key={p.id}>{inr(p.min_sum)}</td>)}</tr>
                <tr><td>Max cover</td>{compare.map((p) => <td key={p.id}>{inr(p.max_sum)}</td>)}</tr>
                <tr><td>Term</td>{compare.map((p) => <td key={p.id}>{p.duration_months} months</td>)}</tr>
                <tr><td>Coverage</td>{compare.map((p) => <td key={p.id}>{p.coverage.split(',').join(', ')}</td>)}</tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
