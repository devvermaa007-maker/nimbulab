# NimbusLab — Mini IaaS Cloud Console

**Course:** Fundamental Cloud Computing (25VA302) — Cloud Hackathon (Problem 1)  
**Student:** `<YOUR_NAME>` | **Roll No:** `<YOUR_ROLL_NUMBER>` | **Section:** `<YOUR_SECTION>`  
**Live Frontend:** `<VERCEL_FRONTEND_URL>`  
**API Health Endpoint:** `<RENDER_BACKEND_URL>/health`  
**Demo Video:** `<DEMO_VIDEO_LINK>`

> **IMPORTANT BEFORE SUBMITTING:** Update `ROLL_NUMBER` in `server/.env` (and Render environment variables) with your exact roll number, and verify the formulas inside [`server/src/config/variant.js`](./server/src/config/variant.js) against your official Problem 1 PDF.

---

## 1. Problem Overview & Cloud Concepts Tested

NimbusLab simulates a multi-tenant **Infrastructure-as-a-Service (IaaS)** control plane that places virtual machines onto a pool of simulated hypervisor hosts, manages the complete VM lifecycle and migration, reacts to load spikes elastically, and bills each tenant purely by replaying an immutable event log.

| Cloud Concept (Units 1–4) | How NimbusLab Implements It |
| --- | --- |
| **Virtualization** | Simulated KVM/QEMU hypervisors partitioning vCPU, RAM, and disk slices across guest VMs. |
| **Resource Pooling** | Dynamic host cluster ledger derived live from active VMs with atomic allocation locks. |
| **Multi-Tenancy** | Strict `tenantId` isolation enforced via JWT RBAC (`403` on cross-tenant access; masked neighbor slices). |
| **IaaS Lifecycle & Migration** | `create`, `start`, `stop`, `pause`, `resume`, `reboot`, `resize`, live/cold `migrate`, `drain`, `terminate`, and volume `snapshots`. |
| **Measured Service** | Append-only immutable event log replayed chronologically to compute itemized INR bills + SHA-256 reconciliation digest + CSV export. |
| **Elasticity** | Auto-scaling policies inject synthetic CPU spikes to trigger `scale-out` / `scale-in` within min/max bounds and tenant quotas. |

## 2. Personal Variant (`ROLL_NUMBER`)

Set `ROLL_NUMBER` in `server/.env` (or Render Env Vars). All parameters are computed deterministically from its last two digits (`R` in `00..99`) inside a single source-of-truth module: [`server/src/config/variant.js`](./server/src/config/variant.js).

- **Physical Host Pool Size:** `4 + (R % 3)` hosts (4–6)
- **Default Placement Policy:** `['best-fit', 'spread', 'first-fit'][R % 3]`
- **Primary Zone:** `['in-north-1a', 'in-north-1b', 'in-west-1a'][R % 3]`
- **Tenant Quotas:** `maxVms`, `maxVcpu`, `maxRamGb`, `maxStorageGb`, `maxSnapshots`
- **Rate Card (INR):** vCPU/hr, RAM GiB/hr, disk GiB/hr, snapshot GiB/hr, migration flat fee
- **Autoscale Thresholds:** `scaleOutCpuThreshold` (`70–85%`), `scaleInCpuThreshold` (`20–30%`)

Inspect live values at `GET /api/variant`, `GET /health`, or inside the **Variant & Docs** tab in the UI.

## 3. Architecture Diagram

See [`docs/architecture.md`](./docs/architecture.md) for the full Mermaid diagram and consistency guarantees.

```text
React + Vite + Tailwind (Vercel Free)
        │  HTTPS + Bearer JWT
        ▼
Node.js + Express REST API (Render Free)
  ├── Auth & RBAC (scrypt + JWT, Multi-Tenant Isolation)
  ├── Scheduler (best-fit / spread / first-fit)
  ├── VM Lifecycle, Live/Cold Migration & Host Drain
  ├── Elasticity / Auto-Scaling Engine
  └── Measured-Service Billing (Immutable Event-Log Replay)
        │
        ▼
Neon / Supabase PostgreSQL Free (advisory lock transactions)
  └── Automatic local atomic JSON fallback for zero-setup dev
```

## 4. Zero-Cost Cloud Services Used

| Layer | Service | Plan | Cost |
| --- | --- | --- | --- |
| Frontend Hosting | Vercel | Hobby (Free) | ₹0 |
| Backend API | Render | Free Web Service | ₹0 |
| Database | Neon / Supabase PostgreSQL | Free Tier | ₹0 |
| Source Control | GitHub | Public Repo (Free) | ₹0 |

*No credit/debit card required. Strictly zero-cost.*

## 5. Test Login Credentials (for Evaluators)

| Role | Email | Password | Purpose |
| --- | --- | --- | --- |
| **CloudOps Admin** | `admin@nimbuslab.edu` | `NimbusAdmin@2026` | Full host pool, add/maintenance/drain hosts, all-tenant billing, reset demo |
| **Tenant A (Alpha Labs)** | `alpha@nimbuslab.edu` | `Tenant@2026` | Standard isolated workspace with seeded VMs, snapshot & auto-scale group |
| **Tenant B (Beta Systems)** | `beta@nimbuslab.edu` | `Tenant@2026` | Verify strict multi-tenant isolation against Alpha Labs |

You can also register a brand-new tenant directly from the login screen.

## 6. Local Development & Testing

```bash
# 1. Install dependencies
npm run install:all

# 2. Configure env (optional — works zero-setup with local JSON fallback!)
cp server/.env.example server/.env
# Edit server/.env and set your ROLL_NUMBER

# 3. Run automated backend test suite (scheduler, billing replay, E2E API)
npm test

# 4. Start backend (http://localhost:4000)
npm run dev:server

# 5. In a second terminal, start frontend (http://localhost:5173)
npm run dev:client
```

## 7. Key REST API Endpoints

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Service health, DB engine & personal variant |
| `GET` | `/api/variant` | Public | Full personal variant configuration & flavors |
| `POST` | `/api/auth/register` | Public | Create new tenant + user workspace |
| `POST` | `/api/auth/login` | Public | Sign in and obtain JWT token |
| `GET` | `/api/overview` | Auth | Cluster pool, VM counts, quota usage & billing summary |
| `GET` | `/api/hosts` | Auth | Hypervisor pool with tenant-masked slices |
| `POST` | `/api/hosts` | Admin | Add new physical host to cluster |
| `PATCH` | `/api/hosts/:id/status` | Admin | Set host `online` / `maintenance` / `drained` |
| `POST` | `/api/hosts/:id/drain` | Admin | Evacuate all active VMs off a host |
| `GET` | `/api/vms` | Auth | List tenant VMs (all VMs for admin) |
| `POST` | `/api/vms` | Auth | Launch VM via chosen placement policy |
| `POST` | `/api/vms/:id/action` | Auth | `start`, `stop`, `pause`, `resume`, `reboot`, `terminate` |
| `POST` | `/api/vms/:id/resize` | Auth | Resize VM flavor with capacity & quota check |
| `POST` | `/api/vms/:id/migrate` | Auth | Live/cold migrate VM to another online host |
| `GET/POST/DELETE` | `/api/snapshots` | Auth | Create, list, restore, or delete VM snapshots |
| `GET/POST` | `/api/autoscale` | Auth | List or create auto-scaling policies |
| `POST` | `/api/autoscale/:id/simulate` | Auth | Inject CPU load to trigger scale-out/scale-in |
| `GET` | `/api/events` | Auth | Immutable append-only event log |
| `GET` | `/api/billing` | Auth | Replayed event-log invoice + SHA-256 digest |
| `GET` | `/api/billing/export.csv` | Auth | Download invoice as CSV |

## 8. Zero-Cost Deployment Guide (Neon/Supabase → Render → Vercel)

1. **Database (Neon or Supabase Free):** Create a project and copy the PostgreSQL `DATABASE_URL`. Tables auto-create and seed on first server boot.
2. **Backend (Render Free):**
   - Push this folder to a **public GitHub repository**.
   - On Render, create a **New Blueprint** (uses `render.yaml`) or **Web Service** with root directory `server`, build `npm install`, start `npm start`, health check `/health`.
   - Set env vars: `ROLL_NUMBER`, `DATABASE_URL`, `CORS_ORIGIN` (your Vercel URL), `JWT_SECRET`.
3. **Frontend (Vercel Free):**
   - Import the same GitHub repo on Vercel with Root Directory `client`.
   - Add env var `VITE_API_URL=https://<your-render-service>.onrender.com`.
   - Deploy (`client/vercel.json` handles SPA routing).
4. **Verify:** Open `https://<your-render-service>.onrender.com/health` and confirm `status: "ok"` and `database.engine: "postgresql-cloud"`.

## 9. Demo Script & Viva Prep

See [`docs/viva-and-demo.md`](./docs/viva-and-demo.md).

## 10. Declarations

- **AI Tools Used:** `<Declare any AI coding assistants used here, e.g., Antigravity / Copilot, and how you reviewed and customized the code.>`
- **Original Work Declaration:** I declare that this submission is my own work for Fundamental Cloud Computing (25VA302), built and deployed individually within the zero-cost policy.
#   n i m b u l a b - 1  
 