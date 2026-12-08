const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const errorHandler = require('./middleware/errorHandler');

// Route imports
const healthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const superadminRoutes = require('./routes/superadminRoutes');
const subjectRoutes = require('./routes/subjectRoutes');
const questionPaperRoutes = require('./routes/questionPaperRoutes');
const driveRoutes = require('./routes/driveRoutes');
const driveRegistrationRoutes = require('./routes/driveRegistrationRoutes');
const examRoutes = require('./routes/examRoutes');
const resultRoutes = require('./routes/resultRoutes');
const candidateRoutes = require('./routes/candidateRoutes');
const studentRoutes = require('./routes/studentRoutes');

const app = express();

// Security HTTP headers
app.use(helmet());

// Cross-Origin Resource Sharing
const clientOrigin = process.env.CLIENT_URL?.trim().replace(/\/+$/, '');
const allowedClientOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];

if (clientOrigin) {
  allowedClientOrigins.push(clientOrigin);
}

if (process.env.NODE_ENV === 'production') {
  allowedClientOrigins.push('https://sss-hiring-platform.vercel.app');
}

app.use(
  cors({
    origin: allowedClientOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// Rate limiter for general API calls
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // limit each IP to 1000 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again later.',
  },
});
app.use('/api/', apiLimiter);

// Express body parsers
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Logging
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// API Routes
app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/superadmin', superadminRoutes);
app.use('/api/subjects', subjectRoutes);
app.use('/api/question-papers', questionPaperRoutes);
app.use('/api/drives', driveRoutes);
app.use('/api/drive-registrations', driveRegistrationRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/results', resultRoutes);
app.use('/api/candidates', candidateRoutes);
app.use('/api/student', studentRoutes);

// 404 Route Handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// Centralized error handling
app.use(errorHandler);

module.exports = app;
