/**
 * Retrieval evaluation: does the right clause come back for real patient questions?
 * Run with the server STOPPED:   node --no-warnings rag/eval.js
 * Prints hit@1 and hit@3 (the right clause is the 1st result / in the top 3).
 */
process.env.SKIP_LOG = '1';
const { createEmbedder } = require('./embedder');
const { retrieve } = require('./retriever');
const store = require('./store');

const CASES = [
  // [plan, question, expected doc title contains, expected clause]
  [1, 'Is knee replacement surgery covered?', 'Family Health', '4.2'],
  [1, 'When will my diabetes be covered? I declared it.', 'Family Health', '4.3'],
  [1, 'Can I claim in the first month for fever?', 'Family Health', '4.1'],
  [1, 'Does this plan cover pregnancy and delivery?', 'Family Health', '4.4'],
  [1, 'What happens if I take a bigger room than allowed?', 'Family Health', '3.2'],
  [1, 'Are medicines after discharge covered?', 'Family Health', '3.4'],
  [1, 'Do I get any bonus if I do not claim?', 'Family Health', '7.1'],
  [1, 'Is dental treatment covered?', 'Family Health', '6.3'],
  [1, 'Can I get treated abroad?', 'Family Health', '6.5'],
  [1, 'Is ayurveda treatment covered?', 'Family Health', '3.7'],
  [2, 'How much co-payment do I pay in Senior Care?', 'Senior Care', '4.1'],
  [2, 'When are my pre-existing diseases covered?', 'Senior Care', '3.2'],
  [1, 'How long does cashless approval take?', 'Claims Procedure', '1.3'],
  [1, 'What documents do I need for a reimbursement claim?', 'Claims Procedure', '3.'],
  [1, 'How many days do I have to submit my claim after discharge?', 'Claims Procedure', '2.2'],
  [1, 'Can I return the policy if I do not like it?', 'Policyholder Rights', '1.1'],
  [1, 'Can I switch my policy to another insurer?', 'Policyholder Rights', '3.1'],
  [5, 'What does my nominee get if I die?', 'Motor and Life', '3.1'],
  [3, 'Is a claim paid if I was drunk driving?', 'Motor and Life', '1.5'],
  [1, 'Is there GST on my health insurance premium?', '', ''], // either 8.3 or 6.1 is right
];

(async () => {
  const embedder = await createEmbedder(store.getMeta('embedder_state'));
  if (store.getMeta('embedder') !== embedder.name) {
    console.log('Index was built with a different embedder. Start the server once to rebuild it.');
    process.exit(1);
  }
  let hit1 = 0;
  let hit3 = 0;
  for (const [planId, q, doc, clause] of CASES) {
    const { all } = await retrieve(embedder, q, { planId, k: 3 });
    const ok = (r) => (!doc && /GST/i.test(r.text)) || (r.docTitle.includes(doc) && r.clause.startsWith(clause));
    const top3 = all.slice(0, 3);
    const h1 = ok(top3[0]);
    const h3 = top3.some(ok);
    hit1 += h1; hit3 += h3;
    console.log(`${h1 ? '✅' : h3 ? '🟡' : '❌'} ${q}\n    → ${top3[0].docTitle} ${top3[0].clause} (score ${top3[0].score})`);
  }
  console.log(`\nEmbedder: ${embedder.name}`);
  console.log(`hit@1: ${hit1}/${CASES.length} (${Math.round((hit1 / CASES.length) * 100)}%)`);
  console.log(`hit@3: ${hit3}/${CASES.length} (${Math.round((hit3 / CASES.length) * 100)}%)`);
})();
