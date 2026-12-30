# 2–3 Minute Demo Video Script & Viva Prep

## Demo Video Script (~2 min 45 sec)

1. **0:00 – 0:25 | Intro & Architecture**
   - Introduce yourself (Name, Roll Number, Section, Course 25VA302).
   - Open NimbusLab login screen; point out the **Personal Variant badge** (`NL-Vxx`, Host Count, Policy, Region).
   - Briefly show `/health` endpoint returning `status: "ok"` and connected DB engine.

2. **0:25 – 0:55 | Virtualization & Resource Pooling**
   - Sign in as **CloudOps Admin (Evaluator)**.
   - Show **Overview** KPIs and **Host Pool** segmented hypervisor bars (vCPU, RAM, Storage per VM).
   - Mention the 3 placement strategies: `best-fit`, `spread`, `first-fit`.

3. **0:55 – 1:35 | VM Lifecycle, Live Migration & Host Drain**
   - Go to **Virtual Machines** → click **Launch VM** → pick flavor, OS, and placement policy → show the **Scheduler Decision** banner.
   - Demonstrate **Pause → Resume → Resize → Migrate** to another host.
   - Go back to **Host Pool** → click **Drain & Evacuate** on a host to show zero-manual-work VM evacuation.

4. **1:35 – 2:05 | Multi-Tenancy Isolation Proof**
   - Sign out and log in as **Alpha Labs**, then switch to **Beta Systems** (or show Beta's view of the Host Pool where Alpha's VMs appear masked as `other-tenant-vm`).
   - Explain JWT RBAC and HTTP `403` protection on cross-tenant VM IDs.

5. **2:05 – 2:35 | Elasticity & Measured-Service Billing**
   - Open **Auto-Scaling** → click **Burst 98%** → show `scale-out` automatically launching a new VM, then **Idle 15%** → `scale-in` releasing it.
   - Open **Billing & Log** → highlight the **reconciliation SHA-256 digest**, itemized per-VM costs, rate card, immutable event log, and click **Export CSV Invoice**.

6. **2:35 – 2:45 | Wrap-Up**
   - Confirm zero-cost deployment stack (Vercel + Render + Neon/Supabase) and show GitHub repository URL.

---

## Likely Viva Questions & Crisp Answers

**Q1: How does NimbusLab prevent two simultaneous VM launches from over-allocating a host?**
- In Postgres mode, every capacity-changing operation runs inside a SQL transaction protected by `pg_advisory_xact_lock`. In local dev mode, a promise mutex queue serializes mutations. Host free capacity is also re-derived directly from active VMs inside that transaction.

**Q2: How is billing implemented — why use an append-only event log instead of a `balance` column?**
- Cloud "measured service" needs auditability. Mutable balances drift during retries or crashes. By appending immutable events (`vm.created`, `vm.stopped`, `vm.resized`, `vm.migrated`, `vm.terminated`, `snapshot.created`) and replaying them chronologically, any invoice can be independently recomputed and verified via its SHA-256 reconciliation hash.

**Q3: Difference between `best-fit`, `spread`, and `first-fit`?**
- `best-fit` (bin-packing) picks the tightest online host that still fits, reducing fragmentation and allowing empty hosts to sleep.
- `spread` (worst-fit) picks the roomiest online host to maximize headroom and fault isolation.
- `first-fit` picks the first eligible host in deterministic order for fast scheduling.

**Q4: How do you enforce multi-tenancy?**
- Every user belongs to a `tenantId` encoded in a signed JWT (`scrypt` salted password hashes). All reads and mutations filter by `tenantId`, and direct cross-tenant access throws `403 TENANT_ISOLATION_VIOLATION`. On the Host Pool view, non-admins see masked slices (`other-tenant-vm`) for neighboring tenants.

**Q5: What happens to billing when a VM is paused vs stopped vs terminated?**
- `running`: 100% vCPU + RAM + persistent storage.
- `paused`: 25% compute factor (memory retained) + 100% storage.
- `stopped`: 0% compute + 100% persistent disk storage.
- `terminated`: 0% everything — metering stops completely.
