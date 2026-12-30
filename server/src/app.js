import express from 'express';
import cors from 'cors';
import { createCloudEngine } from './services/cloudEngine.js';
import { buildInvoiceCsv } from './services/billing.js';
import { requireAdmin, requireAuth, signToken } from './middleware/auth.js';
import { generateId, hashPassword, verifyPassword } from './utils/crypto.js';
import { AppError, badRequest, conflict, unauthorized } from './utils/errors.js';

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const TENANT_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#a855f7'];

export function createApp({ env, variant, store }) {
  const app = express();
  const engine = createCloudEngine({ store, variant });
  const startedAt = new Date().toISOString();

  const allowedOrigins =
    env.corsOrigin === '*'
      ? '*'
      : env.corsOrigin
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Public Health Check (required by hackathon submission form)
  app.get(
    '/health',
    asyncHandler(async (_req, res) => {
      const db = await store.health();
      const status = db.connected ? 'ok' : 'degraded';
      res.status(db.connected ? 200 : 503).json({
        status,
        service: 'nimbuslab-api',
        version: env.appVersion,
        uptimeSeconds: Math.floor(process.uptime()),
        startedAt,
        timestamp: new Date().toISOString(),
        database: db,
        variant: {
          variantId: variant.variantId,
          rollNumber: variant.rollNumber,
          rollSuffix: variant.rollSuffix,
          hostCount: variant.hostCount,
          defaultPlacementPolicy: variant.defaultPlacementPolicy,
          region: variant.region,
          primaryZone: variant.primaryZone,
          currency: variant.currency,
        },
      });
    })
  );

  // Public Personal Variant metadata endpoint
  app.get('/api/variant', (_req, res) => {
    res.json(variant);
  });

  // --- Auth Endpoints ---
  app.post(
    '/api/auth/register',
    asyncHandler(async (req, res) => {
      const name = String(req.body.name || '').trim();
      const email = String(req.body.email || '').trim().toLowerCase();
      const password = String(req.body.password || '');
      const orgName = String(req.body.tenantName || name).trim();

      if (!name || name.length < 2) throw badRequest('Name is required (min 2 characters).');
      if (!email || !email.includes('@')) throw badRequest('Valid email address is required.');
      if (password.length < 6) throw badRequest('Password must be at least 6 characters.');

      const result = await store.mutate((draft) => {
        if (draft.users.some((u) => u.email.toLowerCase() === email)) {
          throw conflict('An account with this email already exists.', 'EMAIL_EXISTS');
        }
        const tenantId = generateId('tnt');
        const slug = `${orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${tenantId.slice(-4)}`;
        const tenant = {
          id: tenantId,
          name: orgName || `${name}'s Workspace`,
          slug,
          plan: 'standard',
          color: TENANT_COLORS[draft.tenants.length % TENANT_COLORS.length],
          createdAt: new Date().toISOString(),
        };
        const user = {
          id: generateId('usr'),
          tenantId,
          name,
          email,
          passwordHash: hashPassword(password),
          role: 'tenant',
          createdAt: new Date().toISOString(),
        };
        draft.tenants.push(tenant);
        draft.users.push(user);
        return { tenant, user };
      });

      const token = signToken(result.user, env.jwtSecret);
      res.status(201).json({
        token,
        user: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          role: result.user.role,
          tenantId: result.user.tenantId,
          tenantName: result.tenant.name,
          tenantColor: result.tenant.color,
        },
      });
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const email = String(req.body.email || '').trim().toLowerCase();
      const password = String(req.body.password || '');
      if (!email || !password) throw badRequest('Email and password are required.');

      const state = await store.read();
      const user = state.users.find((u) => u.email.toLowerCase() === email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        throw unauthorized('Invalid email or password.', 'INVALID_CREDENTIALS');
      }
      const tenant = state.tenants.find((t) => t.id === user.tenantId);
      const token = signToken(user, env.jwtSecret);
      res.json({
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          tenantId: user.tenantId,
          tenantName: tenant?.name || user.tenantId,
          tenantColor: tenant?.color || '#6366f1',
        },
      });
    })
  );

  // --- Protected API ---
  const auth = requireAuth(env.jwtSecret);

  app.get(
    '/api/auth/me',
    auth,
    asyncHandler(async (req, res) => {
      const state = await store.read();
      const tenant = state.tenants.find((t) => t.id === req.user.tenantId);
      res.json({
        ...req.user,
        tenantName: tenant?.name || req.user.tenantId,
        tenantColor: tenant?.color || '#6366f1',
      });
    })
  );

  app.get(
    '/api/overview',
    auth,
    asyncHandler(async (req, res) => {
      const overview = await engine.getOverview(req.user);
      res.json(overview);
    })
  );

  app.get(
    '/api/tenants',
    auth,
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const state = await store.read();
      const list = state.tenants.map((t) => ({
        ...t,
        vmCount: state.vms.filter((v) => v.tenantId === t.id && v.status !== 'terminated').length,
        eventCount: state.events.filter((e) => e.tenantId === t.id).length,
      }));
      res.json(list);
    })
  );

  // --- Physical Hosts (Resource Pool) ---
  app.get(
    '/api/hosts',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.listHosts(req.user));
    })
  );

  app.post(
    '/api/hosts',
    auth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.status(201).json(await engine.addHost(req.user, req.body));
    })
  );

  app.patch(
    '/api/hosts/:hostId/status',
    auth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json(await engine.setHostStatus(req.user, req.params.hostId, req.body.status));
    })
  );

  app.post(
    '/api/hosts/:hostId/drain',
    auth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      res.json(await engine.drainHost(req.user, req.params.hostId));
    })
  );

  // --- Virtual Machines (IaaS Lifecycle & Migration) ---
  app.get(
    '/api/vms',
    auth,
    asyncHandler(async (req, res) => {
      const vms = await engine.listVms(req.user, {
        includeTerminated: req.query.includeTerminated === 'true',
        status: req.query.status || null,
        hostId: req.query.hostId || null,
        tenantId: req.query.tenantId || null,
      });
      res.json(vms);
    })
  );

  app.get(
    '/api/vms/:vmId',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.getVm(req.user, req.params.vmId));
    })
  );

  app.post(
    '/api/vms',
    auth,
    asyncHandler(async (req, res) => {
      const result = await engine.createVm(req.user, req.body);
      res.status(201).json(result);
    })
  );

  app.post(
    '/api/vms/:vmId/action',
    auth,
    asyncHandler(async (req, res) => {
      const action = String(req.body.action || '').trim().toLowerCase();
      res.json(await engine.performVmAction(req.user, req.params.vmId, action));
    })
  );

  app.post(
    '/api/vms/:vmId/resize',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.resizeVm(req.user, req.params.vmId, req.body.flavorId));
    })
  );

  app.post(
    '/api/vms/:vmId/migrate',
    auth,
    asyncHandler(async (req, res) => {
      res.json(
        await engine.migrateVm(
          req.user,
          req.params.vmId,
          req.body.targetHostId || null,
          req.body.reason || 'manual-rebalance'
        )
      );
    })
  );

  // --- Snapshots ---
  app.get(
    '/api/snapshots',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.listSnapshots(req.user));
    })
  );

  app.post(
    '/api/snapshots',
    auth,
    asyncHandler(async (req, res) => {
      res.status(201).json(await engine.createSnapshot(req.user, req.body));
    })
  );

  app.post(
    '/api/snapshots/:snapshotId/restore',
    auth,
    asyncHandler(async (req, res) => {
      res.status(201).json(
        await engine.restoreSnapshot(req.user, req.params.snapshotId, req.body?.name)
      );
    })
  );

  app.delete(
    '/api/snapshots/:snapshotId',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.deleteSnapshot(req.user, req.params.snapshotId));
    })
  );

  // --- Elasticity / Auto-Scaling ---
  app.get(
    '/api/autoscale',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.listAutoscalePolicies(req.user));
    })
  );

  app.post(
    '/api/autoscale',
    auth,
    asyncHandler(async (req, res) => {
      res.status(201).json(await engine.createAutoscalePolicy(req.user, req.body));
    })
  );

  app.post(
    '/api/autoscale/:policyId/simulate',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.simulateAutoscaleLoad(req.user, req.params.policyId, req.body.cpu));
    })
  );

  // --- Immutable Event Log & Measured-Service Billing ---
  app.get(
    '/api/events',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.listEvents(req.user, req.query.limit));
    })
  );

  app.get(
    '/api/billing',
    auth,
    asyncHandler(async (req, res) => {
      res.json(await engine.getBilling(req.user, req.query.tenantId || null));
    })
  );

  app.get(
    '/api/billing/export.csv',
    auth,
    asyncHandler(async (req, res) => {
      const targetTenant =
        req.user.role === 'admin' ? req.query.tenantId || 'tnt-alpha' : req.user.tenantId;
      const bill = await engine.getBilling(req.user, targetTenant);
      const csv = buildInvoiceCsv(bill, bill.tenantName);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="nimbuslab-invoice-${bill.tenantId}.csv"`
      );
      res.send(csv);
    })
  );

  // Demo reset endpoint (admin only — handy during viva/evaluation!)
  app.post(
    '/api/admin/reset-demo',
    auth,
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await store.reset());
    })
  );

  // 404 fallback
  app.use((req, res) => {
    res.status(404).json({
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: `Endpoint not found: ${req.method} ${req.originalUrl}`,
      },
    });
  });

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          details: err.details || undefined,
        },
      });
    }
    console.error('[NimbusLab API Error]', err);
    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Unexpected server error occurred.',
      },
    });
  });

  return app;
}
