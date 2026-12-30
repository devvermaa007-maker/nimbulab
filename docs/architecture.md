# NimbusLab — Architecture Diagram

```mermaid
flowchart TB
    subgraph ClientLayer["Presentation Layer (Vercel Free Tier)"]
        UI["React + Vite + Tailwind Console\n(Overview, VMs, Host Pool, Auto-Scale, Snapshots, Billing)"]
    end

    subgraph ApiLayer["Control Plane API (Render Free Web Service)"]
        API["Node.js + Express REST API\n/health · /api/auth · /api/vms · /api/hosts · /api/billing"]
        AUTH["JWT Auth & RBAC Middleware\n(Multi-Tenant Isolation + scrypt hashing)"]
        VAR["Personal Variant Config\n(Derived from ROLL_NUMBER suffix)"]
    end

    subgraph CoreEngine["IaaS Orchestration Engine"]
        SCHED["VM Scheduler\n(best-fit · spread · first-fit)"]
        LIFE["VM Lifecycle & Migration Engine\n(State Machine + Live/Cold Move + Host Drain)"]
        ASG["Elasticity / Auto-Scaling Engine\n(CPU Thresholds · Scale-Out / Scale-In)"]
        BILL["Measured-Service Billing Engine\n(Pure Immutable Event-Log Replay + SHA-256 Digest)"]
    end

    subgraph DataLayer["Persistence Layer (Zero-Cost Approved)"]
        PG[("Neon / Supabase PostgreSQL\nAdvisory Lock Transactions\n(tenants, users, hosts, vms, snapshots, policies, events)")]
        LOCAL[("Local Atomic JSON Store\n(Zero-Setup Dev Fallback)")]
    end

    UI -->|"HTTPS JSON + Bearer JWT"| API
    API --> AUTH
    AUTH --> VAR
    API --> SCHED
    API --> LIFE
    API --> ASG
    API --> BILL
    SCHED --> PG
    LIFE --> PG
    ASG --> PG
    BILL --> PG
    SCHED -.->|"if DATABASE_URL unset"| LOCAL
    LIFE -.-> LOCAL
    ASG -.-> LOCAL
    BILL -.-> LOCAL
```

## Key Architectural Guarantees
1. **No Double-Allocation:** Every VM placement, resize, migration, and drain executes inside an atomic transaction (`pg_advisory_xact_lock` on Postgres, promise mutex + temp-file rename on local JSON).
2. **Derived Capacity Ledger:** Host utilization (`usedVcpu`, `usedRamGb`, `usedStorageGb`) is always calculated from active non-terminated VMs so usage counters can never drift.
3. **Strict Multi-Tenancy:** Every endpoint checks `tenantId` ownership; non-admin attempts to read, stop, resize, migrate, or delete another tenant's VM return HTTP `403 TENANT_ISOLATION_VIOLATION`.
4. **Immutable Measured-Service Billing:** Events are strictly append-only (`ON CONFLICT DO NOTHING` in Postgres). Invoices are never stored as mutable balances — they are replayed chronologically from the event log and signed with a SHA-256 reconciliation hash.
