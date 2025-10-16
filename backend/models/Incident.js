const mongoose = require('mongoose');

const incidentSchema = new mongoose.Schema({
  category: {
    type: String,
    required: true,
    enum: ['emergency', 'crime', 'accident', 'hazard', 'suspicious', 'other'],
    trim: true
  },
  description: {
    type: String,
    required: true,
    maxlength: 1000
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      required: true
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: function(coords) {
          return coords.length === 2 && 
                 coords[0] >= -180 && coords[0] <= 180 && // longitude
                 coords[1] >= -90 && coords[1] <= 90;     // latitude
        },
        message: 'Invalid coordinates format. Expected [longitude, latitude]'
      }
    }
  },
  status: {
    type: String,
    required: true,
    enum: ['reported', 'verified', 'investigating', 'resolved', 'false_alarm'],
    default: 'reported'
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'critical'],
    default: 'medium'
  },
  isPublic: {
    type: Boolean,
    default: true
  },
  images: [{
    type: String // URLs to uploaded images
  }],
  reportedAt: {
    type: Date,
    default: Date.now
  },
  resolvedAt: {
    type: Date
  }
}, {
  timestamps: true
});

// Index for geospatial queries
incidentSchema.index({ location: '2dsphere' });
incidentSchema.index({ status: 1, reportedAt: -1 });
incidentSchema.index({ userId: 1, reportedAt: -1 });
incidentSchema.index({ category: 1, status: 1 });

module.exports = mongoose.model('Incident', incidentSchema);