const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true
  },
  password: {
    type: String,
    required: function() {
      return !this.googleId; // Password not required for OAuth users
    },
    minlength: 6
  },
  firstName: {
    type: String,
    required: true,
    trim: true
  },
  lastName: {
    type: String,
    required: true,
    trim: true
  },
  phone: {
    type: String,
    trim: true
  },
  isActive: {
    type: Boolean,
    default: true
  },
  role: {
    type: String,
    enum: ['user', 'admin', 'moderator'],
    default: 'user'
  },
  // OAuth fields
  googleId: {
    type: String,
    sparse: true // Allow multiple null values
  },
  avatar: {
    type: String // URL to profile picture
  },
  // Notification settings
  notificationSettings: {
    pushEnabled: {
      type: Boolean,
      default: true
    },
    emailEnabled: {
      type: Boolean,
      default: true
    },
    nearbyIncidents: {
      type: Boolean,
      default: true
    },
    radiusKm: {
      type: Number,
      default: 5, // 5km radius for nearby notifications
      min: 1,
      max: 50
    },
    categories: [{
      type: String,
      enum: ['emergency', 'crime', 'accident', 'hazard', 'suspicious', 'other']
    }] // Empty array means all categories
  },
  // Firebase Cloud Messaging tokens
  fcmTokens: [{
    token: String,
    deviceId: String,
    platform: String, // 'ios', 'android', 'web'
    lastUsed: {
      type: Date,
      default: Date.now
    }
  }],
  // User location for nearby notifications (optional)
  lastKnownLocation: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point'
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      default: undefined
    }
  },
  // Account verification
  emailVerified: {
    type: Boolean,
    default: false
  },
  emailVerificationToken: String,
  passwordResetToken: String,
  passwordResetExpires: Date,
  
  // Timestamps for last activity
  lastLogin: Date,
  lastLocationUpdate: Date
}, {
  timestamps: true
});

// Indexes for queries and authentication
userSchema.index({ email: 1 });
userSchema.index({ username: 1 });
userSchema.index({ googleId: 1 });

// Index for location-based notification queries
userSchema.index({ lastKnownLocation: '2dsphere' });
userSchema.index({ 'notificationSettings.nearbyIncidents': 1, isActive: 1 });

// Compound index for FCM token cleanup
userSchema.index({ 'fcmTokens.lastUsed': 1, isActive: 1 });

module.exports = mongoose.model('User', userSchema);