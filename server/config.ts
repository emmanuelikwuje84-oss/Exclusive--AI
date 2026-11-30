import crypto from 'node:crypto';

export const config = {
  port: Number(process.env.PORT || 3000),
  appUrl: (process.env.APP_URL || '').replace(/\/+$/, ''),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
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
