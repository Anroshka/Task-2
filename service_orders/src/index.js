const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { z } = require('zod');
const pino = require('pino');
const pinoHttp = require('pino-http');

require('dotenv').config();

const app = express();
const prisma = new PrismaClient();
const logger = pino({ level: 'info' });

const PORT = process.env.PORT || 3002;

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
const createOrderSchema = z.object({
  items: z.array(z.object({
    product: z.string(),
    quantity: z.number().int().positive(),
  })),
  total_amount: z.number().positive(),
});

const updateStatusSchema = z.object({
  status: z.enum(['created', 'in_progress', 'completed', 'cancelled']),
});

// Helper: Standard Response
const sendResponse = (res, success, data = null, error = null, status = 200) => {
  res.status(status).json({ success, data, error });
};

// Middleware: User Context
const userContext = (req, res, next) => {
  const userId = req.headers['x-user-id'];
  if (!userId) {
    return sendResponse(res, false, null, { code: 'UNAUTHORIZED', message: 'User context missing' }, 401);
  }
  req.userId = userId;
  next();
};

// Routes

// POST / - Create Order
app.post('/', userContext, async (req, res) => {
  try {
    const { items, total_amount } = createOrderSchema.parse(req.body);

    const order = await prisma.order.create({
      data: {
        user_id: req.userId,
        items,
        total_amount,
        status: 'created'
      }
    });

    logger.info({ event: 'Order Created', orderId: order.id, userId: req.userId });
    sendResponse(res, true, { id: order.id }, null, 201);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return sendResponse(res, false, null, { code: 'VALIDATION_ERROR', message: err.errors }, 400);
    }
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// GET / - List Orders
app.get('/', userContext, async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const skip = (page - 1) * limit;

  try {
    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where: { user_id: req.userId },
        skip,
        take: limit,
        orderBy: { created_at: 'desc' }
      }),
      prisma.order.count({ where: { user_id: req.userId } })
    ]);

    sendResponse(res, true, { orders, total, page, limit });
  } catch (err) {
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// GET /:id - Order Details
app.get('/:id', userContext, async (req, res) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id }
    });

    if (!order) {
      return sendResponse(res, false, null, { code: 'NOT_FOUND', message: 'Order not found' }, 404);
    }

    // Check ownership (or admin role if we implemented that check here)
    if (order.user_id !== req.userId) {
      return sendResponse(res, false, null, { code: 'FORBIDDEN', message: 'Access denied' }, 403);
    }

    sendResponse(res, true, order);
  } catch (err) {
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// PATCH /:id/status - Update Status
app.patch('/:id/status', userContext, async (req, res) => {
  try {
    const { status } = updateStatusSchema.parse(req.body);
    
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) {
      return sendResponse(res, false, null, { code: 'NOT_FOUND', message: 'Order not found' }, 404);
    }

    // Check ownership
    if (order.user_id !== req.userId) {
      return sendResponse(res, false, null, { code: 'FORBIDDEN', message: 'Access denied' }, 403);
    }

    // Simple state machine check could go here
    // For now, just update

    const updatedOrder = await prisma.order.update({
      where: { id: req.params.id },
      data: { status }
    });

    logger.info({ event: 'Status Updated', orderId: updatedOrder.id, oldStatus: order.status, newStatus: status });
    sendResponse(res, true, { id: updatedOrder.id, status: updatedOrder.status });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return sendResponse(res, false, null, { code: 'VALIDATION_ERROR', message: err.errors }, 400);
    }
    logger.error(err);
    sendResponse(res, false, null, { code: 'INTERNAL_ERROR', message: 'Internal Server Error' }, 500);
  }
});

// DELETE /:id - Cancel Order
app.delete('/:id', userContext, async (req, res) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) {
      return sendResponse(res, false, null, { code: 'NOT_FOUND', message: 'Order not found' }, 404);
    }

    if (order.user_id !== req.userId) {
      return sendResponse(res, false, null, { code: 'FORBIDDEN', message: 'Access denied' }, 403);
    }

    // Instead of deleting, we usually set status to cancelled, but prompt says "DELETE /:id (отмена заказа)"
    // I will set status to cancelled as per "Статусная модель: ... / Отменена"
    // But if the verb is DELETE, maybe I should delete?
    // "DELETE /:id (отмена заказа)" -> usually implies cancellation logic.
    // I'll update status to cancelled.

    const updatedOrder = await prisma.order.update({
      where: { id: req.params.id },
      data: { status: 'cancelled' }
    });

    logger.info({ event: 'Order Cancelled', orderId: updatedOrder.id });
    sendResponse(res, true, { id: updatedOrder.id, status: 'cancelled' });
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
  logger.info(`Service Orders running on port ${PORT}`);
});
