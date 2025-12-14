const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const rateLimit = require('express-rate-limit');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const pino = require('pino');
const pinoHttp = require('pino-http');

require('dotenv').config();

const app = express();
const logger = pino({ level: 'info' });
const requestLogger = pinoHttp({ logger });

const PORT = process.env.PORT || 3000;
const SERVICE_USERS_URL = process.env.SERVICE_USERS_URL || 'http://localhost:3001';
const SERVICE_ORDERS_URL = process.env.SERVICE_ORDERS_URL || 'http://localhost:3002';
const JWT_SECRET = process.env.JWT_SECRET;

// Middleware: Request ID & Logging
app.use((req, res, next) => {
  req.id = uuidv4();
  res.setHeader('X-Request-ID', req.id);
  next();
});
app.use(requestLogger);

// Middleware: CORS
app.use(cors());

// Middleware: Rate Limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Middleware: Auth Check
const authMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;
  
  if (!authHeader) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'No token provided' }
    });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    // Pass user info to downstream services via headers
    req.headers['x-user-id'] = decoded.id;
    req.headers['x-user-roles'] = JSON.stringify(decoded.roles || []);
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Invalid token' }
    });
  }
};

// Proxy Options
const proxyOptions = {
  changeOrigin: true,
  pathRewrite: {
    // Keep the path as is, services expect /v1/... or we can strip it if services are mounted at /
    // The prompt says "Endpoints: POST /register", implying services are mounted at root or /v1 is handled by them.
    // Usually, it's cleaner if the service handles its own prefix or we strip it.
    // Let's assume services are mounted at root, so we strip /v1/users to / and /v1/orders to /
    // BUT, the prompt says "Endpoints: POST /register" for Service Users.
    // If I request /v1/users/register, it should go to /register on Service Users.
    '^/v1/users': '',
    '^/v1/orders': '',
  },
  onProxyReq: (proxyReq, req, res) => {
    // Ensure X-Request-ID is passed
    proxyReq.setHeader('X-Request-ID', req.id);
    if (req.headers['x-user-id']) {
      proxyReq.setHeader('x-user-id', req.headers['x-user-id']);
    }
    if (req.headers['x-user-roles']) {
      proxyReq.setHeader('x-user-roles', req.headers['x-user-roles']);
    }
  },
  onError: (err, req, res) => {
    logger.error(err);
    res.status(500).json({
      success: false,
      error: { code: 'PROXY_ERROR', message: 'Service unavailable' }
    });
  }
};

// Routes Configuration

// Public Routes (Users)
app.use('/v1/users/register', createProxyMiddleware({ 
  target: SERVICE_USERS_URL, 
  ...proxyOptions,
  pathRewrite: { '^/v1/users/register': '/register' } 
}));

app.use('/v1/users/login', createProxyMiddleware({ 
  target: SERVICE_USERS_URL, 
  ...proxyOptions,
  pathRewrite: { '^/v1/users/login': '/login' }
}));

// Protected Routes (Users)
app.use('/v1/users', authMiddleware, createProxyMiddleware({ 
  target: SERVICE_USERS_URL, 
  ...proxyOptions 
}));

// Protected Routes (Orders)
app.use('/v1/orders', authMiddleware, createProxyMiddleware({ 
  target: SERVICE_ORDERS_URL, 
  ...proxyOptions 
}));

// Health Check
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Route not found' }
  });
});

app.listen(PORT, '0.0.0.0', () => {
  logger.info(`API Gateway running on port ${PORT}`);
});
