const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const passport = require('passport');
require('dotenv').config();

// Import workers
const riskScoringWorker = require('./workers/riskScoringWorker');
const notificationService = require('./services/notificationService');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Initialize Passport
app.use(passport.initialize());

// MongoDB connection
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/safemap', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    console.log('MongoDB connected successfully');
  } catch (error) {
    console.error('MongoDB connection error:', error);
    process.exit(1);
  }
};

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/incidents', require('./routes/incidents'));
app.use('/api/users', require('./routes/users'));
app.use('/api/heatmap', require('./routes/heatmap'));
app.use('/api/notifications', require('./routes/notifications'));

app.get('/', (req, res) => {
  res.json({ message: 'SafeMap API Server' });
});

// Start server
const startServer = async () => {
  await connectDB();
  
  // Start background workers
  riskScoringWorker.start();
  
  app.listen(PORT, () => {
    console.log(`SafeMap API Server running on port ${PORT}`);
    console.log(`🔧 Risk scoring worker: Active`);
    console.log(`📱 Firebase notifications: ${process.env.FIREBASE_PROJECT_ID ? 'Configured' : 'Development mode'}`);
  });
};

startServer();
