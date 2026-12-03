# Deploy on Azure: App Service + Microsoft Foundry

| Piece | Azure service | Why |
|---|---|---|
| Website + backend + RAG | **Azure App Service** (Linux, Node 24 LTS, Free F1) | Runs the Node.js app |
| AI model that writes answers | **Microsoft Foundry** (a chat model deployment) | Hosts the LLM |

Foundry does not host the website itself; it provides the model the app calls.

## Part A: Create the AI model in Microsoft Foundry (10 min)

1. Go to **ai.azure.com** and sign in with your Azure account.
2. Create a **project** (pick any name and a region near India, e.g. Central India or South India if available).
3. Open **Models + endpoints** → **Deploy model** → choose a chat model (e.g. `gpt-4.1-mini` or `gpt-5-mini`) → Deploy.
4. Note down three things from the deployment page:
   - **Deployment name** (e.g. `gpt-5-mini`)
   - **Endpoint**: `https://<your-resource>.openai.azure.com/`
   - **Key**

Test locally first: create `server/.env` with

```
OPENAI_BASE_URL=https://<your-resource>.openai.azure.com/openai/v1/
OPENAI_API_KEY=<your key>
OPENAI_MODEL=<your deployment name>
```

Run `npm run server`. Admin → Knowledge Base should show `Answer generator: openai:<deployment name>`,
and Policy Assistant answers show the green **AI answer** badge.

## Part B: Deploy the app to Azure App Service (15 min)

1. In VS Code, install the **Azure App Service** extension and sign in to Azure.
2. In the `insurance-app` folder terminal, build the website once:
   ```
   npm run build
   ```
3. In the Azure panel: **App Services** → right-click your subscription → **Create New Web App...**
   - Name: e.g. `securelife-yourname` (must be unique)
   - Runtime: **Node 24 LTS**
   - Pricing tier: **Free (F1)**
4. When it's created, right-click the new web app → **Settings / Environment variables**
   (or in the Azure portal: Web App → **Settings → Environment variables**), and add:

   | Name | Value |
   |---|---|
   | `SCM_DO_BUILD_DURING_DEPLOYMENT` | `true` |
   | `JWT_SECRET` | any long random text |
   | `OPENAI_BASE_URL` | `https://<your-resource>.openai.azure.com/openai/v1/` |
   | `OPENAI_API_KEY` | your Foundry key |
   | `OPENAI_MODEL` | your deployment name |

   Save. (`PORT` is set by Azure automatically; the app already reads it.)
5. Right-click the web app → **Deploy to Web App...** → choose the `insurance-app` folder → confirm.
   Azure runs `npm install` (which also installs the server) and `npm run build`, then `npm start`.
6. Open `https://<your-app-name>.azurewebsites.net`. The first load can take a minute while the
   knowledge base is built.

## If something goes wrong

- Web App → **Log stream** shows the server output. Look for `🚀 API running` and `📚 RAG index built`.
- Answers show "Quoted from policy" instead of "AI answer": the Foundry settings are wrong.
  Admin → Knowledge Base shows the generator in use, and the server log prints the error.
- The Free tier is for testing: it has limited CPU time and the app sleeps when idle, so open the
  link a few minutes before presenting.
- Demo data (test policies, claims, uploads) may reset when you redeploy. Demo logins, plans and the
  knowledge base are recreated automatically.

## Production upgrade (for the presentation)

App Service (paid tier) or AKS for the services · Azure Database for PostgreSQL with pgvector ·
Foundry embedding model instead of the built-in embedder · Azure AI Search as the vector store ·
Key Vault for secrets · data in an India region.
