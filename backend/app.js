require('dotenv').config({ quiet: true });
const { randomUUID } = require('node:crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const limits = require('./middleware/limits');

const app = express();
const hops = Number(process.env.TRUST_PROXY_HOPS);
if (Number.isSafeInteger(hops) && hops > 0) app.set('trust proxy', hops);
app.use(helmet());
app.use((req, res, next) => {
  req.id = randomUUID();
  res.set('X-Request-Id', req.id);
  next();
});
app.use(cors({
  origin: (process.env.FRONTEND_URL || 'http://localhost:5173').trim().replace(/\/$/, ''),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['X-Request-Id'],
}));
app.use(express.json());
app.use('/api/v1/auth', limits.auth, require('./routes/authRoutes'));
app.use('/api/v1/transcription', require('./routes/transcriptionRoutes'));
app.use('/api/v1/doubt', require('./routes/doubtRoutes'));

app.get('/', (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ message: 'Database unavailable.' });
  }
  res.json({ message: 'Abyss API Engine is online and operational.' });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = [400, 413, 415].includes(err.status) ? err.status : 500;
  console.error({ requestId: req.id, status });
  res.status(status).json({ success: false, message: status === 500 ? 'Internal server error.' : 'Invalid request body.' });
});

if (require.main === module) {
  connectDB().then(() => app.listen(process.env.PORT || 3000, '0.0.0.0'))
    .catch(() => {
      console.error('Database connection failed.');
      process.exit(1);
    });
}

module.exports = app;
