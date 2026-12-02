import './config/publicDns.js';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { connectDB, getDatabaseStatus } from './config/db.js';
import { seedDatabase } from './seed.js';

import authRoutes from './routes/authRoutes.js';
import dealRoutes from './routes/dealRoutes.js';
import transactionRoutes from './routes/transactionRoutes.js';
import agentRoutes from './routes/agentRoutes.js';
import counterPartyRoutes from './routes/counterPartyRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;
const distPath = path.join(__dirname, '..', 'dist');
const hasFrontendBuild = fs.existsSync(distPath);

// Robust CORS Middleware
app.use(cors({
  origin: (origin, callback) => callback(null, true),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Climeto-Client', 'Accept'],
}));

// Fallback headers for all responses (including preflight and errors)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Climeto-Client, Accept');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use(express.json());

let databaseReady = false;
app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  if (!databaseReady) {
    return res.status(503).json({
      success: false,
      message: 'Database is still connecting. Wait a few seconds and sign in again.',
    });
  }
  next();
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/deals', dealRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/counterparties', counterPartyRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  const database = getDatabaseStatus();
  res.json({
    status: database.connected ? 'OK' : 'DEGRADED',
    server: 'Trading Portal REST API',
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV || 'development',
    database,
  });
});

// Ensure unknown /api routes always return JSON instead of HTML fallback
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API route not found: ${req.method} ${req.originalUrl}`,
  });
});

// Serve React frontend whenever dist/ exists (Render / production)
if (hasFrontendBuild) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
  console.log(`Serving static frontend from: ${distPath}`);
}

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({
    success: false,
    message: err.message || 'Internal server error',
  });
});

// Start Server & Connect Database
const startServer = async () => {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
    console.log(`Mode: ${process.env.NODE_ENV || 'development'}`);
    console.log(`Frontend build: ${hasFrontendBuild ? 'yes' : 'no'}`);
  });

  try {
    await connectDB();
    await seedDatabase();
    console.log('Database ready.');
  } catch (error) {
    console.error('Failed to connect database:', error);
  } finally {
    databaseReady = true;
  }
};

startServer();
