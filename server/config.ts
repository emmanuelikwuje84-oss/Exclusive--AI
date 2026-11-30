import crypto from 'node:crypto';

export const config = {
  port: Number(process.env.PORT || 3000),
  appUrl: (process.env.APP_URL || '').replace(/\/+$/, ''),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  appleClientId: process.env.APPLE_CLIENT_ID || '',
  appleTeamId: process.env.APPLE_TEAM_ID || '',
  appleKeyId: process.env.APPLE_KEY_ID || '',
  applePrivateKey: (process.env.APPLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || '',
  githubClientId: process.env.GITHUB_CLIENT_ID || '',
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET || '',
  databaseUrl: process.env.DATABASE_URL || '',
  imageGenApiKey: process.env.IMAGE_GEN_API_KEY || '',
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  isProduction: process.env.NODE_ENV === 'production',
};

export function resolveBaseUrl(reqOrigin?: string, hostHeader?: string, proto?: string): string {
  if (config.appUrl) return config.appUrl;
  if (reqOrigin) return reqOrigin.replace(/\/+$/, '');
  if (hostHeader) return `${proto || 'https'}://${hostHeader}`;
  return `http://localhost:${config.port}`;
}
