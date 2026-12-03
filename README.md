# 🛡️ SecureLife: Health Insurance Platform with a RAG Policy Assistant

A full-stack insurance web app built around the **patient's journey**: compare plans, get an instant quote,
buy a policy, file and track claims, and ask an **AI Policy Assistant** that answers questions
**only from the actual policy wording**, with clause-level citations.

The assistant uses **RAG (Retrieval-Augmented Generation)**: it first retrieves the relevant policy clauses,
then generates an answer from those clauses only. It can't make up cover rules, and every answer shows its source.

> Built as a learning and demo project. Plans, prices and policy documents are **fictional samples**.

---

## ✨ Features

### For patients (Client app)
- **Browse and compare** health, vehicle and life plans side by side
- **Instant premium calculator**: age, family size, smoker status, vehicle age; GST applied by plan type
  (0% on individual health and life, 18% on motor)
- **Buy a policy** with nominee details and a demo payment (UPI / card / net banking)
- **Dashboard**: active policies, total cover, open claims, renewal reminders
- **Policy certificate** you can print or save as PDF
- **File claims** with supporting documents (bills, discharge summary, prescriptions, photos)
- **Track claims** with a progress bar and a full timeline
- **Renew** expiring policies
- 💬 **Policy Assistant (RAG)**: ask *"Is knee replacement covered?"* and get an answer that cites the exact clause

### For insurance staff (Admin portal)
- **Dashboard**: customers, active and pending policies, premium collected, claims ratio
- **Underwriting**: approve or reject policy applications
- **Claims workflow**: Submitted → Under Review → Approved (full or partial) → Settled, or Rejected
- **View claim documents** before deciding
- **Products**: create plans and turn them on or off
- **Customers**: searchable list
- 📚 **Knowledge Base**: upload policy documents (PDF, MD, TXT), inspect chunks, re-index,
  a **retrieval debugger** with per-clause scores, and a log of every question with 👍/👎 feedback

### Business rules enforced on the server
- The premium is always recalculated on the server (never trusted from the browser)
- Claims are allowed only on active policies, within the policy period and the remaining cover
- Claim status can only move through valid steps
- Customers can only see their own policies, claims and documents

---

## 🧠 How the RAG Policy Assistant works

```mermaid
flowchart LR
    A[1. Ingest<br/>policy documents] --> B[2. Chunk<br/>one clause = one chunk]
    B --> C[3. Embed<br/>text → vector]
    C --> D[(4. Store<br/>chunks + vectors)]
    Q[Patient question] --> E[5. Retrieve<br/>vector + BM25 hybrid,<br/>filtered to patient's plan]
    D --> E
    E --> F[6. Generate<br/>answer with citations]
    F --> G[Answer + clause sources]
```

| Step | What happens | Code |
|---|---|---|
| 1. Ingest | Loads 5 sample policy documents; admins can upload more | `server/rag/index.js` |
| 2. Chunk | Splits documents by clause number, keeping section and clause for citations | `server/rag/chunker.js` |
| 3. Embed | Built-in TF-IDF embedder with an insurance synonym map; optional neural model (MiniLM) | `server/rag/embedder.js` |
| 4. Store | Chunks, vectors and the question log in SQLite (pgvector in production) | `server/rag/store.js` |
| 5. Retrieve | 65% vector similarity + 35% BM25 keyword score, limited to the patient's plan | `server/rag/retriever.js` |
| 6. Generate | An LLM writes the answer from the retrieved clauses only, citing `[1]`, `[2]`. With no LLM configured, it quotes the best sentences | `server/rag/generator.js` |

**Guardrails:** refuses questions the documents don't cover, blocks prompt-injection attempts,
adds a note on medical-advice questions, and treats document text as data, never as instructions.

**Retrieval accuracy:** 20 real patient questions → the correct clause is ranked first in **19/20 (95%)**.
Run it yourself with `npm run eval` in `server/`.

Full details, demo script and limitations: **[RAG.md](RAG.md)**

---

## 🏗️ Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, React Router |
| Backend | Node.js 22.13+ / 24, Express |
| Database | SQLite (Node's built-in `node:sqlite`, no setup needed) |
| Auth | JWT, bcrypt-hashed passwords, role-based access (customer / admin) |
| File uploads | Multer (PDF, JPG, PNG; 5 MB each) |
| RAG | Custom pipeline: clause chunker, TF-IDF or MiniLM embeddings, hybrid BM25 + vector retrieval |
| LLM (optional) | **Microsoft Foundry** (Azure OpenAI), Anthropic Claude, OpenAI, or a local Ollama model |
| PDF parsing | unpdf |

---

## 🚀 Getting started

### Prerequisites
- **Node.js 22.13 or newer** (Node 24 LTS recommended), check with `node -v`
- Git

### Install and run

```bash
git clone https://github.com/<your-username>/insurance-app.git
cd insurance-app
npm run install-all
```

Start the backend (terminal 1):
```bash
npm run server
```
You should see `🚀 API running on http://localhost:5000` and `📚 RAG index built`.

Start the frontend (terminal 2):
```bash
npm run client
```

Open **http://localhost:5173**

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Customer | demo@insure.com | demo123 |
| Admin | admin@insure.com | admin123 |

The database is created and filled with demo data on first run. Delete `server/insurance.db` to reset.

### Try it in 2 minutes
1. Open **Policy Assistant** and click *"Is knee replacement surgery covered?"*, then click the `[1]` citation
2. Log in as the customer, buy a plan, then log in as admin and approve it under **Admin Panel → Policies**
3. As the customer, file a claim with a document; as admin, move it through Review → Approve → Settle
4. Open **Admin Panel → Knowledge Base** and try the retrieval debugger

---

## 🤖 Connecting an AI model (optional)

Without a model, the assistant still works by quoting the most relevant policy sentences.
To get AI-written answers, copy `server/.env.example` to `server/.env` and set **one** option.

**Microsoft Foundry (Azure OpenAI)**
```env
OPENAI_BASE_URL=https://<your-resource>.openai.azure.com/openai/v1/
OPENAI_API_KEY=<your key>
OPENAI_MODEL=<your deployment name, e.g. gpt-4.1-mini>
```

Other options (Anthropic Claude, OpenAI, local Ollama) are listed in `server/.env.example`.
Restart the server; **Admin → Knowledge Base** shows which generator is active.

> ⚠️ Never commit `server/.env`. It is already listed in `.gitignore`.

---

## 📁 Project structure

```
insurance-app/
├── client/                  # React frontend (Vite)
│   └── src/
│       ├── App.jsx          # routes, navbar, auth context
│       ├── api.js           # fetch helpers, uploads, formatters
│       └── pages/           # Home, PlanDetail, Auth, Dashboard, PolicyDetail,
│                            # ClaimDetail, Assistant, Admin, KnowledgeBase
├── server/                  # Express backend
│   ├── index.js             # REST API: auth, products, policies, claims, documents, admin
│   ├── db.js                # SQLite schema + seed data
│   ├── utils.js             # JWT middleware, premium calculator
│   ├── rag/                 # RAG pipeline
│   │   ├── docs/            # sample policy wordings (the knowledge base)
│   │   ├── chunker.js  embedder.js  store.js  retriever.js  generator.js
│   │   ├── index.js         # pipeline + assistant & knowledge-base API
│   │   └── eval.js          # retrieval accuracy test
│   └── .env.example         # LLM configuration template
├── RAG.md                   # RAG design, demo script, evaluation, limitations
├── DEPLOY-AZURE.md          # deploy on Azure App Service + Microsoft Foundry
└── README.md
```

---

## 🔌 Main API endpoints

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Public |
| GET | `/api/products`, `/api/products/:id` | Public |
| POST | `/api/products/:id/quote` | Public |
| POST | `/api/policies` · GET `/api/policies/my`, `/api/policies/:id` | Customer |
| POST | `/api/claims` · GET `/api/claims/my`, `/api/claims/:id` | Customer / admin |
| POST | `/api/claims/:id/documents` · GET `/api/documents/:id` | Owner / admin |
| POST | `/api/assistant/ask`, `/api/assistant/feedback` | Public (policy questions need login) |
| GET | `/api/admin/stats`, `/policies`, `/claims`, `/products`, `/customers` | Admin |
| GET/POST/DELETE | `/api/admin/rag/documents`, `/reindex`, `/search`, `/queries`, `/status` | Admin |

---

## ☁️ Deployment

Step-by-step guide for **Azure App Service** (the app) + **Microsoft Foundry** (the AI model):
**[DEPLOY-AZURE.md](DEPLOY-AZURE.md)**

---

## 🗺️ Roadmap

The target production architecture splits this app into microservices
(Identity, Catalog, Pricing, Underwriting, Policy, Payment, Claims, Document, Notification, AI Agent and more)
communicating through events, with:

- [ ] Real payments (Razorpay, UPI AutoPay)
- [ ] Email / SMS / WhatsApp notifications
- [ ] Neural embeddings by default and a re-ranker model
- [ ] Conversation memory in the assistant
- [ ] Ops Copilot for claims officers (claim summaries, tariff checks)
- [ ] PostgreSQL + pgvector, cloud document storage

---

## ⚠️ Disclaimer

This is a learning and demonstration project. All plans, prices and policy wordings are **fictional samples**
and are not the terms of any real insurer. The assistant explains policy wording; it does not give medical,
legal or financial advice.
