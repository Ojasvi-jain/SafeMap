const express = require('express');
const router = express.Router();
const Incident = require('../models/Incident');
const User = require('../models/User');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const notificationService = require('../services/notificationService');

// GET /api/incidents - Get all incidents with optional filters
router.get('/', optionalAuth, async (req, res) => {
  try {
    const { 
      status, 
      category, 
      userId, 
      lat, 
      lng, 
      radius = 5000, // 5km default radius
      limit = 50,
      page = 1 
    } = req.query;

    let query = {};
    
    // Filter by status
    if (status) {
      query.status = status;
    }
    
    // Filter by category
    if (category) {
      query.category = category;
    }
    
    // Filter by user
    if (userId) {
      query.userId = userId;
    }
    
    // Geospatial query if coordinates provided
    if (lat && lng) {
      query.location = {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: [parseFloat(lng), parseFloat(lat)]
          },
          $maxDistance: parseInt(radius)
        }
      };
    }

    const incidents = await Incident.find(query)
      .populate('userId', 'username firstName lastName')
      .sort({ reportedAt: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    const total = await Incident.countDocuments(query);

    res.json({
      success: true,
      data: incidents,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching incidents',
      error: error.message
    });
  }
});

// GET /api/incidents/:id - Get single incident
router.get('/:id', async (req, res) => {
  try {
    const incident = await Incident.findById(req.params.id)
      .populate('userId', 'username firstName lastName email');
    
    if (!incident) {
      return res.status(404).json({
        success: false,
        message: 'Incident not found'
      });
    }

    res.json({
      success: true,
      data: incident
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching incident',
      error: error.message
    });
  }
});

// POST /api/incidents - Create new incident
router.post('/', authenticateToken, async (req, res) => {
  try {
    const {
      category,
      description,
      location,
      status = 'reported',
      priority = 'medium',
      images = []
    } = req.body;

    // Validate required fields
    if (!category || !description || !location) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields: category, description, location'
      });
    }

    const incident = new Incident({
      category,
      description,
      location,
      status,
      userId: req.user._id, // Use authenticated user
      priority,
      images
    });

    await incident.save();
    await incident.populate('userId', 'username firstName lastName');

    // Trigger nearby incident notifications asynchronously
    setImmediate(async () => {
      try {
        await notificationService.sendNearbyIncidentNotification(incident);
      } catch (error) {
        console.error('Error sending nearby incident notifications:', error);
      }
    });

    res.status(201).json({
      success: true,
      data: incident,
      message: 'Incident reported successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: 'Error creating incident',
      error: error.message
    });
  }
});

// PUT /api/incidents/:id - Update incident
router.put('/:id', async (req, res) => {
  try {
    const allowedUpdates = ['category', 'description', 'status', 'priority', 'images', 'resolvedAt'];
    const updates = {};
    
    // Filter only allowed updates
    Object.keys(req.body).forEach(key => {
      if (allowedUpdates.includes(key)) {
        updates[key] = req.body[key];
      }
    });

    // Set resolvedAt if status is being changed to resolved
    if (updates.status === 'resolved' && !updates.resolvedAt) {
      updates.resolvedAt = new Date();
    }

    const incident = await Incident.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    ).populate('userId', 'username firstName lastName');

    if (!incident) {
      return res.status(404).json({
        success: false,
        message: 'Incident not found'
      });
    }

    res.json({
      success: true,
      data: incident,
      message: 'Incident updated successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: 'Error updating incident',
      error: error.message
    });
  }
});

// DELETE /api/incidents/:id - Delete incident
router.delete('/:id', async (req, res) => {
  try {
    const incident = await Incident.findByIdAndDelete(req.params.id);
    
    if (!incident) {
      return res.status(404).json({
        success: false,
        message: 'Incident not found'
      });
    }

    res.json({
      success: true,
      message: 'Incident deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error deleting incident',
      error: error.message
    });
  }
});

// GET /api/incidents/nearby/:lat/:lng - Get incidents near coordinates
router.get('/nearby/:lat/:lng', async (req, res) => {
  try {
    const { lat, lng } = req.params;
    const { radius = 5000, limit = 20 } = req.query;

    const incidents = await Incident.find({
      location: {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: [parseFloat(lng), parseFloat(lat)]
          },
          $maxDistance: parseInt(radius)
        }
      },
      isPublic: true
    })
    .populate('userId', 'username firstName lastName')
    .limit(parseInt(limit))
    .sort({ reportedAt: -1 });

    res.json({
      success: true,
      data: incidents
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Error fetching nearby incidents',
      error: error.message
    });
  }
});

module.exports = router;