import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'nimbuslab-dev-secret-change-in-production-2026',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  databaseUrl: process.env.DATABASE_URL || '',
  rollNumber: process.env.ROLL_NUMBER || '00',
  dataFilePath: path.resolve(__dirname, '../../data/nimbuslab.json'),
  demoAdminPassword: process.env.DEMO_ADMIN_PASSWORD || 'NimbusAdmin@2026',
  demoTenantPassword: process.env.DEMO_TENANT_PASSWORD || 'Tenant@2026',
  appVersion: '1.0.0',
};
