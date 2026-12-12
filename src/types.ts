export interface SayanLocalConfig {
  baseUrl: string;
  token: string;
  useProxy: boolean;
}

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  pass: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
}

export type KeyLockMode = 'tofu_ip_app' | 'app_only' | 'strict_prebound';

export interface ApiKey {
  id: string;
  name: string;
  key: string;
  status: 'active' | 'revoked';
  createdAt: string;
  scope: 'all' | 'readonly' | 'reports_only' | 'read_write';
  requestCount: number;
  writeCount?: number;
  lastUsed?: string;
  expectedAppId?: string;
  lockMode?: KeyLockMode;
  boundIp?: string | null;
  boundAppId?: string | null;
  lockedAt?: string | null;
  requireSignature?: boolean;
  appSecret?: string;
  allowedTables?: string[];
  blockedAttempts?: number;
}

export interface SecurityAlert {
  id: string;
  timestamp: string;
  type:
    | 'ip_mismatch'
    | 'app_mismatch'
    | 'invalid_key'
    | 'signature_failed'
    | 'sql_blocked'
    | 'admin_auth_failed'
    | 'rate_limited';
  severity: 'medium' | 'high' | 'critical';
  ip: string;
  appId?: string;
  keyId?: string;
  keyName?: string;
  endpoint: string;
  message: string;
}

export interface AdminAuthStatus {
  needsSetup: boolean;
  authenticated: boolean;
  envPasscodeActive: boolean;
  requiresUsername?: boolean;
  lockedUntil?: number | null;
}

export interface SayanReportQuery {
  id: string;
  name: string;
  queryText: string;
  description: string;
  category: 'فروش' | 'خرید' | 'مشتریان' | 'حسابداری' | 'انبارداری';
  isCustom: boolean;
  lastExecuted?: string;
  success?: boolean;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  url: string;
  endpoint?: string;
  method: string;
  ip: string;
  status: number;
  responseTime: number;
  message?: string;
  error?: string;
  apiKeyName?: string;
  source: string;
}

export interface SystemStatus {
  dbConnected: boolean;
  dbError?: string | null;
  proxyConnected: boolean;
  uptime: string;
  totalRequests: number;
  successRate: number;
}
