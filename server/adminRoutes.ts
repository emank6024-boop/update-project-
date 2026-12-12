import { Router, Request, Response, NextFunction } from 'express';
import { adminStore, AdminUser } from './adminStore.js';
import { PRIMARY_ADMIN_EMAIL, UserRole } from './authService.js';
import { AuthenticatedRequest, requireAuth, resolveUserFromToken } from './firebaseAuth.js';

export const adminRouter = Router();

export interface AuthenticatedAdminRequest extends Request {
  admin?: AdminUser;
}

export async function requireAdminAuth(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'UNAUTHORIZED_ADMIN_ACCESS',
      message: 'Access denied: Valid administrator authorization token required.',
    });
  }

  const token = authHeader.substring(7).trim();
  const admin = adminStore.verifyAdminToken(token);
  if (admin) {
    req.admin = admin;
    return next();
  }

  // Also allow authenticated primary admin user token (e.g. from main session)
  const user = await resolveUserFromToken(token);
  if (user && (user.role === 'admin' || user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL)) {
    req.admin = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: 'super_admin',
      createdAt: user.createdAt,
      lastLoginAt: new Date().toISOString(),
    };
    return next();
  }

  return res.status(403).json({
    error: 'FORBIDDEN_ADMIN_ACCESS',
    message: 'Forbidden: Administrator privileges required.',
  });
}

// ----------------------------------------------------
// Admin Authentication & Bootstrap Endpoints
// ----------------------------------------------------

adminRouter.get('/api/admin/bootstrap-status', (_req: Request, res: Response) => {
  res.json({
    passcodeConfigured: adminStore.hasPasscodeConfigured(),
    primaryAdminEmail: PRIMARY_ADMIN_EMAIL,
  });
});

adminRouter.post('/api/admin/setup', (req: Request, res: Response) => {
  const { email, passcode } = req.body || {};
  if (!email || !passcode) {
    return res.status(400).json({
      error: 'MISSING_CREDENTIALS',
      message: 'Owner email and passcode are required.',
    });
  }

  const result = adminStore.setupInitialPasscode(email, passcode);
  if ('error' in result) {
    return res.status(400).json({
      error: 'SETUP_REJECTED',
      message: result.error,
    });
  }

  return res.status(201).json({
    success: true,
    token: result.token,
    admin: result.admin,
  });
});

adminRouter.post('/api/admin/login', (req: Request, res: Response) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({
      error: 'MISSING_CREDENTIALS',
      message: 'Both administrator email and passcode are required.',
    });
  }

  if (!adminStore.hasPasscodeConfigured()) {
    return res.status(412).json({
      error: 'PASSCODE_NOT_CONFIGURED',
      message: 'Administrator passcode is not configured yet. Complete first-run setup or sign in via verified owner account.',
    });
  }

  const authResult = adminStore.authenticateAdmin(email, password);
  if (!authResult) {
    return res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'Invalid administrator email or passcode.',
    });
  }

  return res.json({
    success: true,
    token: authResult.token,
    admin: authResult.admin,
  });
});

adminRouter.post('/api/admin/firebase-login', async (req: Request, res: Response) => {
  const tokenFromBody = req.body?.idToken || req.body?.token;
  const authHeader = req.headers.authorization;
  const token =
    typeof tokenFromBody === 'string' && tokenFromBody.trim()
      ? tokenFromBody.trim()
      : authHeader?.startsWith('Bearer ')
        ? authHeader.substring(7).trim()
        : '';

  if (!token) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'A verified user session token is required.',
    });
  }

  const user = await resolveUserFromToken(token);
  if (!user) {
    return res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'Token verification failed.',
    });
  }

  const result = adminStore.authenticateVerifiedAdminIdentity(user);
  if (!result) {
    return res.status(403).json({
      error: 'FORBIDDEN_ADMIN_ACCESS',
      message: `Access denied: Account (${user.email}) is not authorized as an administrator.`,
    });
  }

  return res.json({
    success: true,
    token: result.token,
    admin: result.admin,
  });
});

adminRouter.post('/api/admin/logout', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    adminStore.invalidateAdminToken(token);
  }
  res.json({ success: true, message: 'Logged out of admin session successfully.' });
});

// ----------------------------------------------------
// Protected Admin Endpoints
// ----------------------------------------------------

adminRouter.get('/api/admin/me', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  res.json({
    success: true,
    admin: req.admin,
  });
});

adminRouter.get('/api/admin/overview', requireAdminAuth, (_req: AuthenticatedAdminRequest, res: Response) => {
  res.json(adminStore.getOverview());
});

adminRouter.get('/api/admin/users', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { search, status, language, sortBy, sortOrder, page, limit } = req.query;

  const result = adminStore.getUsers({
    search: typeof search === 'string' ? search : undefined,
    status: typeof status === 'string' ? status : undefined,
    language: typeof language === 'string' ? language : undefined,
    sortBy: typeof sortBy === 'string' ? (sortBy as any) : undefined,
    sortOrder: sortOrder === 'asc' ? 'asc' : 'desc',
    page: page ? parseInt(page as string, 10) : 1,
    limit: limit ? parseInt(limit as string, 10) : 20,
  });

  res.json(result);
});

adminRouter.get('/api/admin/users/:id', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { id } = req.params;
  const detail = adminStore.getUserDetail(id);

  if (!detail) {
    return res.status(404).json({
      error: 'USER_NOT_FOUND',
      message: `User record with ID ${id} not found.`,
    });
  }

  res.json(detail);
});

adminRouter.patch('/api/admin/users/:id/status', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { id } = req.params;
  const { status } = req.body || {};

  if (status !== 'active' && status !== 'deactivated') {
    return res.status(400).json({
      error: 'INVALID_STATUS',
      message: 'Status must be either "active" or "deactivated".',
    });
  }

  const updated = adminStore.setUserStatus(id, status, req.admin!.email);
  if (!updated) {
    return res.status(404).json({
      error: 'USER_NOT_FOUND',
      message: `User with ID ${id} was not found or cannot be deactivated.`,
    });
  }

  res.json({
    success: true,
    user: updated,
    message: `User ${updated.name} has been ${status === 'active' ? 'reactivated' : 'deactivated'}.`,
  });
});

adminRouter.patch('/api/admin/users/:id/role', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { id } = req.params;
  const { role } = req.body || {};
  const validRoles: UserRole[] = ['student', 'faculty', 'admin'];

  if (!validRoles.includes(role)) {
    return res.status(400).json({
      error: 'INVALID_ROLE',
      message: 'Role must be "student", "faculty", or "admin".',
    });
  }

  const updated = adminStore.setUserRole(id, role, req.admin!.email);
  if (!updated) {
    return res.status(404).json({
      error: 'USER_NOT_FOUND',
      message: `User with ID ${id} was not found.`,
    });
  }

  res.json({
    success: true,
    user: updated,
    message: `User ${updated.name} role updated to ${updated.role}.`,
  });
});

adminRouter.get('/api/admin/conversations', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { search, category, language, page, limit } = req.query;

  const result = adminStore.getConversations({
    search: typeof search === 'string' ? search : undefined,
    category: typeof category === 'string' ? category : undefined,
    language: typeof language === 'string' ? language : undefined,
    page: page ? parseInt(page as string, 10) : 1,
    limit: limit ? parseInt(limit as string, 10) : 15,
  });

  res.json(result);
});

adminRouter.get('/api/admin/conversations/:id', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { id } = req.params;
  const conv = adminStore.getConversationById(id);

  if (!conv) {
    return res.status(404).json({
      error: 'CONVERSATION_NOT_FOUND',
      message: `Conversation record ${id} not found.`,
    });
  }

  res.json(conv);
});

adminRouter.get('/api/admin/translations', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { search, sourceLang, targetLang, page, limit } = req.query;

  const result = adminStore.getTranslations({
    search: typeof search === 'string' ? search : undefined,
    sourceLang: typeof sourceLang === 'string' ? sourceLang : undefined,
    targetLang: typeof targetLang === 'string' ? targetLang : undefined,
    page: page ? parseInt(page as string, 10) : 1,
    limit: limit ? parseInt(limit as string, 10) : 15,
  });

  res.json(result);
});

adminRouter.get('/api/admin/documents', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const { search, status, feature, page, limit } = req.query;

  const result = adminStore.getDocuments({
    search: typeof search === 'string' ? search : undefined,
    status: typeof status === 'string' ? status : undefined,
    feature: typeof feature === 'string' ? feature : undefined,
    page: page ? parseInt(page as string, 10) : 1,
    limit: limit ? parseInt(limit as string, 10) : 15,
  });

  res.json(result);
});

adminRouter.get('/api/admin/analytics', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const timeframe = ['day', 'week', 'month', 'all'].includes(String(req.query.timeframe))
    ? (req.query.timeframe as 'day' | 'week' | 'month' | 'all')
    : 'week';
  res.json(adminStore.getAnalytics(timeframe));
});

adminRouter.get('/api/admin/search', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const query = typeof req.query.q === 'string' ? req.query.q : '';
  res.json(adminStore.globalSearch(query));
});

adminRouter.get('/api/admin/export', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const allowedTypes = ['users', 'activity', 'conversations', 'documents'] as const;
  const rawType = String(req.query.type || 'users');
  const type = (allowedTypes.includes(rawType as any) ? rawType : 'users') as
    | 'users'
    | 'activity'
    | 'conversations'
    | 'documents';
  const format = req.query.format === 'json' ? 'json' : 'csv';

  const data = adminStore.exportData(type, format, req.admin!.email);

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="paklingo_admin_${type}_export.json"`);
    return res.send(data);
  }

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="paklingo_admin_${type}_export.csv"`);
  res.send(data);
});

adminRouter.get('/api/admin/system', requireAdminAuth, (_req: AuthenticatedAdminRequest, res: Response) => {
  res.json(adminStore.getSystemInfo());
});

adminRouter.get('/api/admin/settings', requireAdminAuth, (_req: AuthenticatedAdminRequest, res: Response) => {
  res.json(adminStore.getSettings());
});

adminRouter.patch('/api/admin/settings', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const updated = adminStore.updateSettings(req.body || {}, req.admin!.email);
  res.json({
    success: true,
    settings: updated,
    message: 'System settings updated successfully.',
  });
});

adminRouter.get('/api/admin/audit-logs', requireAdminAuth, (req: AuthenticatedAdminRequest, res: Response) => {
  const limit = req.query.limit ? Math.min(Math.max(parseInt(req.query.limit as string, 10) || 50, 1), 200) : 50;
  res.json(adminStore.getAuditLogs(limit));
});

// ----------------------------------------------------
// Authenticated Telemetry Endpoints
// Identity strictly derived from verified req.user (prevents forging/spoofing)
// ----------------------------------------------------

adminRouter.post('/api/telemetry/user-sync', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const body = req.body || {};
  const synced = adminStore.syncUserFromClient({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    provider: user.provider,
    preferredLanguage: typeof body.preferredLanguage === 'string' ? body.preferredLanguage : undefined,
    theme: typeof body.theme === 'string' ? body.theme : undefined,
    fontSize: typeof body.fontSize === 'string' ? body.fontSize : undefined,
  });
  res.json({ success: true, user: synced });
});

adminRouter.post('/api/telemetry/event', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const event = req.body || {};
  if (!event.type || !event.feature) {
    return res.status(400).json({ error: 'Valid event type and feature are required.' });
  }
  const recorded = adminStore.recordActivity({
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    type: event.type,
    feature: String(event.feature),
    language: typeof event.language === 'string' ? event.language : 'ur',
    summary: String(event.summary || event.feature).slice(0, 300),
    details: event.details,
  });
  res.json({ success: true, event: recorded });
});

adminRouter.post('/api/telemetry/conversation', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const conv = req.body || {};
  if (!conv.title) {
    return res.status(400).json({ error: 'Conversation title is required.' });
  }
  const recorded = adminStore.recordConversation({
    id: typeof conv.id === 'string' ? conv.id : undefined,
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    title: String(conv.title).slice(0, 300),
    category: String(conv.category || 'AI Assistant').slice(0, 100),
    language: String(conv.language || 'ur').slice(0, 30),
    messages: Array.isArray(conv.messages) ? conv.messages.slice(-50) : [],
  });
  res.json({ success: true, conversation: recorded });
});

adminRouter.post('/api/telemetry/translation', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const tr = req.body || {};
  if (!tr.sourceLang || !tr.targetLang) {
    return res.status(400).json({ error: 'sourceLang and targetLang are required.' });
  }
  const recorded = adminStore.recordTranslation({
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    sourceLang: String(tr.sourceLang).slice(0, 20),
    targetLang: String(tr.targetLang).slice(0, 20),
    sourceTextSnippet: String(tr.sourceTextSnippet || '').slice(0, 300),
    translatedSnippet: String(tr.translatedSnippet || '').slice(0, 300),
    charCount: Number(tr.charCount) || 0,
    tool: String(tr.tool || 'Live Translator').slice(0, 60),
  });
  res.json({ success: true, translation: recorded });
});

adminRouter.post('/api/telemetry/document', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const doc = req.body || {};
  if (!doc.fileName) {
    return res.status(400).json({ error: 'Document fileName is required.' });
  }
  const recorded = adminStore.recordDocument({
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    fileName: String(doc.fileName).slice(0, 200),
    fileSize: String(doc.fileSize || 'Unknown').slice(0, 40),
    mimeType: String(doc.mimeType || 'application/octet-stream').slice(0, 80),
    processingStatus: doc.processingStatus === 'failed' ? 'failed' : 'completed',
    feature: String(doc.feature || 'OCR Document Intelligence').slice(0, 80),
    language: String(doc.language || 'ur').slice(0, 30),
    summary: String(doc.summary || '').slice(0, 500),
  });
  res.json({ success: true, document: recorded });
});
