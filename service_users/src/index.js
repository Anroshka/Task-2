const express = require('express');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const pino = require('pino');
const pinoHttp = require('pino-http');

require('dotenv').config();

const app = express();
const prisma = new PrismaClient();
const logger = pino({ level: 'info' });

const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET;

app.use(express.json());

// Middleware: Logging & Request ID
app.use((req, res, next) => {
  const reqId = req.headers['x-request-id'] || 'unknown';
  req.id = reqId;
  res.setHeader('X-Request-ID', reqId);
  next();
});
app.use(pinoHttp({ logger, genReqId: (req) => req.id }));

// Validation Schemas
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(2),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

const updateProfileSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email().optional(),
});

// Helper: Standard Response
const sendResponse = (res, success, data = null, error = null, status = 200) => {
  res.status(status).json({ success, data, error });
};

// Routes

// POST /register
app.post('/register', async (req, res) => {
  try {
    const { email, password, name } = registerSchema.parse(req.body);

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return sendResponse(res, false, null, { code: 'USER_EXISTS', message: 'User already exists' }, 400);
    }

    const password_hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { email, password_hash, name, roles: ['user'] },
    });

    sendResponse(res, true, { id: user.id }, null, 201);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return sendResponse(res, false, null, { code: 'VALIDATION_ERROR', message: err.errors }, 400);
    }
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// POST /login
app.post('/login', async (req, res) => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return sendResponse(res, false, null, { code: 'AUTH_FAILED', message: 'Invalid credentials' }, 401);
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, roles: user.roles },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    sendResponse(res, true, { token }, null, 200);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return sendResponse(res, false, null, { code: 'VALIDATION_ERROR', message: err.errors }, 400);
    }
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// GET /me
app.get('/me', async (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) {
    return sendResponse(res, false, null, { code: 'UNAUTHORIZED', message: 'User context missing' }, 401);
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return sendResponse(res, false, null, { code: 'NOT_FOUND', message: 'User not found' }, 404);
    }
    const { password_hash, ...userProfile } = user;
    sendResponse(res, true, userProfile);
  } catch (err) {
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// PATCH /me
app.patch('/me', async (req, res) => {
  const userId = req.headers['x-user-id'];
  if (!userId) {
    return sendResponse(res, false, null, { code: 'UNAUTHORIZED', message: 'User context missing' }, 401);
  }

  try {
    const data = updateProfileSchema.parse(req.body);
    const user = await prisma.user.update({
      where: { id: userId },
      data,
    });
    const { password_hash, ...userProfile } = user;
    sendResponse(res, true, userProfile);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return sendResponse(res, false, null, { code: 'VALIDATION_ERROR', message: err.errors }, 400);
    }
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// GET / (Admin only)
app.get('/', async (req, res) => {
  const rolesHeader = req.headers['x-user-roles'];
  let roles = [];
  try {
    roles = JSON.parse(rolesHeader || '[]');
  } catch (e) {
    roles = [];
  }

  if (!roles.includes('admin')) {
    return sendResponse(res, false, null, { code: 'FORBIDDEN', message: 'Access denied' }, 403);
  }

  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const skip = (page - 1) * limit;

  try {
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        skip,
        take: limit,
        select: { id: true, email: true, name: true, roles: true, created_at: true }
      }),
      prisma.user.count()
    ]);

    sendResponse(res, true, { users, total, page, limit });
  } catch (err) {
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// Health Check
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, '0.0.0.0', () => {
  logger.info(`Service Users running on port ${PORT}`);
});
