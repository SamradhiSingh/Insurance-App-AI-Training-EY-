import { useEffect, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';

const SUGGESTIONS = [
  'Is knee replacement surgery covered?',
  'When will my pre-existing diabetes be covered?',
  'What happens if I choose a bigger hospital room?',
  'How long does cashless approval take?',
  'What documents do I need for a claim?',
  'Can I cancel the policy if I don\'t like it?',
];

// Turns "text [1] more [2]" into text with clickable citation chips
function AnswerText({ text, onCite }) {
  return (
    <div style={{ whiteSpace: 'pre-line' }}>
      {text.split(/(\[\d+\])/g).map((part, i) => {
        const m = part.match(/^\[(\d+)\]$/);
        return m
          ? <button key={i} className="cite" onClick={() => onCite(Number(m[1]))} aria-label={`Show source ${m[1]}`}>{m[1]}</button>
          : <span key={i}>{part}</span>;
      })}
    </div>
  );
}

function Message({ msg }) {
  const [open, setOpen] = useState(null);
  const [vote, setVote] = useState(null);
  if (msg.role === 'user') return <div className="bubble user">{msg.text}</div>;
  if (msg.error) return <div className="bubble bot error">{msg.error}</div>;
  const r = msg.data;
  const sendVote = (helpful) => { setVote(helpful); api('/assistant/feedback', { method: 'POST', body: { queryId: r.queryId, helpful } }); };
  return (
    <div className="bubble bot">
      <AnswerText text={r.answer} onCite={(n) => setOpen(open === n ? null : n)} />
      {r.citations.length > 0 && (
        <div className="sources">
          <div className="small muted">Sources from the policy wording:</div>
          {r.citations.map((c) => (
            <div key={c.n}>
              <button className={`source ${open === c.n ? 'on' : ''}`} onClick={() => setOpen(open === c.n ? null : c.n)}>
                [{c.n}] {c.docTitle.replace(' - Policy Wording', '')} › {c.section}{c.clause && ` › clause ${c.clause}`}
                <span className="muted"> · match {Math.round(Math.min(c.score, 1) * 100)}%</span>
              </button>
              {open === c.n && <blockquote className="clause">{c.clause && <b>{c.clause} </b>}{c.text}</blockquote>}
            </div>
          ))}
        </div>
      )}
      <div className="row between small muted" style={{ marginTop: 10 }}>
        <span>
          <span className={`badge ${r.mode === 'llm' ? 'badge-approved' : r.mode === 'guardrail' ? 'badge-rejected' : 'badge-under_review'}`}>
            {r.mode === 'llm' ? 'AI answer' : r.mode === 'guardrail' ? 'Guardrail' : 'Quoted from policy'}
          </span>{' '}
          {r.latencyMs} ms{r.model ? ` · ${r.model}` : ''}
        </span>
        {r.mode !== 'guardrail' && (
          <span>
            Helpful?{' '}
            <button className={`vote ${vote === true ? 'on' : ''}`} onClick={() => sendVote(true)} aria-label="Helpful">👍</button>
            <button className={`vote ${vote === false ? 'on' : ''}`} onClick={() => sendVote(false)} aria-label="Not helpful">👎</button>
          </span>
        )}
      </div>
    </div>
  );
}

export default function Assistant() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [scope, setScope] = useState(params.get('policy') ? `policy:${params.get('policy')}` : `plan:${params.get('plan') || 1}`);
  const [messages, setMessages] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    api('/products').then(setProducts);
    if (user?.role === 'customer') {
      api('/policies/my').then((ps) => {
        const usable = ps.filter((p) => ['ACTIVE', 'PENDING'].includes(p.status));
        setPolicies(usable);
        if (!params.get('policy') && !params.get('plan') && usable[0]) setScope(`policy:${usable[0].id}`);
      });
    }
  }, [user]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, busy]);

  const ask = async (question) => {
    const text = (question ?? q).trim();
    if (!text || busy) return;
    setQ('');
    setMessages((m) => [...m, { role: 'user', text }]);
    setBusy(true);
    const [kind, id] = scope.split(':');
    try {
      const data = await api('/assistant/ask', { method: 'POST', body: { question: text, [kind === 'policy' ? 'policyId' : 'planId']: Number(id) } });
      setMessages((m) => [...m, { role: 'bot', data }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'bot', error: e.message }]);
    } finally { setBusy(false); }
  };

  return (
    <div className="assistant">
      <div className="row between">
        <div>
          <h2 style={{ marginBottom: 4 }}>Policy Assistant</h2>
          <p className="muted" style={{ margin: 0 }}>Ask anything about cover, waiting periods, claims or premiums. Answers come only from the policy wording, with sources.</p>
        </div>
        <label className="small">Ask about
          <select value={scope} onChange={(e) => { setScope(e.target.value); setMessages([]); }} style={{ display: 'block', marginTop: 4 }}>
            {policies.length > 0 && (
              <optgroup label="My policies">
                {policies.map((p) => <option key={p.id} value={`policy:${p.id}`}>{p.product_name} · {p.policy_number}</option>)}
              </optgroup>
            )}
            <optgroup label="Any plan">
              {products.map((p) => <option key={p.id} value={`plan:${p.id}`}>{p.name}</option>)}
            </optgroup>
          </select>
        </label>
      </div>

      <div className="card chat">
        {messages.length === 0 && (
          <div className="empty">
            <p className="muted">Try one of these:</p>
            <div className="chips">
              {SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}
            </div>
            {!user && <p className="small muted">Tip: <Link to="/login">log in</Link> to ask about your own policy.</p>}
          </div>
        )}
        {messages.map((m, i) => <Message key={i} msg={m} />)}
        {busy && <div className="bubble bot muted">Searching the policy wording…</div>}
        <div ref={endRef} />
      </div>

      <form className="row ask-bar" onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Is cataract surgery covered?" maxLength={500} aria-label="Your question" />
        <button className="btn" disabled={busy || !q.trim()}>Ask</button>
      </form>
      <p className="small muted">The assistant explains your policy. It does not give medical advice or make claim decisions.</p>
    </div>
  );
}
