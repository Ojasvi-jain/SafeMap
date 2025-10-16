const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');
const notificationService = require('../services/notificationService');

// Register FCM token for push notifications
router.post('/register-token', authenticateToken, async (req, res) => {
  try {
    const { token, deviceId, platform } = req.body;
    
    if (!token || !deviceId || !platform) {
      return res.status(400).json({
        success: false,
        message: 'Token, deviceId, and platform are required'
      });
    }
    
    const result = await notificationService.registerFCMToken(req.user._id, {
      token,
      deviceId,
      platform
    });
    
    if (result.success) {
      res.json({
        success: true,
        message: 'FCM token registered successfully'
      });
    } else {
      res.status(500).json({
        success: false,
        message: result.error || 'Failed to register FCM token'
      });
    }
  } catch (error) {
    console.error('FCM token registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
});

// Update notification settings
router.put('/settings', authenticateToken, async (req, res) => {
  try {
    const allowedSettings = [
      'pushEnabled',
      'emailEnabled', 
      'nearbyIncidents',
      'radiusKm',
      'categories'
    ];
    
    const updates = {};
    Object.keys(req.body).forEach(key => {
      if (allowedSettings.includes(key)) {
        updates[key] = req.body[key];
      }
    });
    
    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid settings provided'
      });
    }
    
    // Validate radiusKm
    if (updates.radiusKm !== undefined) {
      if (updates.radiusKm < 1 || updates.radiusKm > 50) {
        return res.status(400).json({
          success: false,
          message: 'Radius must be between 1 and 50 km'
        });
      }
    }
    
    // Validate categories
    if (updates.categories !== undefined) {
      const validCategories = ['emergency', 'crime', 'accident', 'hazard', 'suspicious', 'other'];
      const invalidCategories = updates.categories.filter(cat => !validCategories.includes(cat));
      
      if (invalidCategories.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid categories: ${invalidCategories.join(', ')}`
        });
      }
    }
    
    const result = await notificationService.updateNotificationSettings(req.user._id, updates);
    
    if (result.success) {
      res.json({
        success: true,
        message: 'Notification settings updated successfully',
        data: result.settings
      });
    } else {
      res.status(500).json({
        success: false,
        message: result.error || 'Failed to update notification settings'
      });
    }
  } catch (error) {
    console.error('Notification settings update error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
});

// Get current notification settings
router.get('/settings', authenticateToken, async (req, res) => {
  try {
    res.json({
      success: true,
      data: req.user.notificationSettings
    });
  } catch (error) {
    console.error('Get notification settings error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
});

// Test notification (for development)
router.post('/test', authenticateToken, async (req, res) => {
  try {
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({
        success: false,
        message: 'Test notifications not available in production'
      });
    }
    
    const { title, body } = req.body;
    
    const result = await notificationService.sendNotification(
      [req.user._id],
      {
        title: title || 'Test Notification',
        body: body || 'This is a test notification from SafeMap'
      },
      {
        type: 'test',
        timestamp: Date.now().toString()
      }
    );
    
    res.json({
      success: true,
      message: 'Test notification sent',
      data: result
    });
  } catch (error) {
    console.error('Test notification error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
});

// Get notification history (placeholder for future implementation)
router.get('/history', authenticateToken, async (req, res) => {
  try {
    // This would typically fetch from a notifications history table
    // For now, return empty array
    res.json({
      success: true,
      data: [],
      message: 'Notification history not yet implemented'
    });
  } catch (error) {
    console.error('Notification history error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
});

// Unregister FCM token (when user logs out or uninstalls app)
router.delete('/token', authenticateToken, async (req, res) => {
  try {
    const { deviceId } = req.body;
    
    if (!deviceId) {
      return res.status(400).json({
        success: false,
        message: 'Device ID is required'
      });
    }
    
    const User = require('../models/User');
    const user = await User.findById(req.user._id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    // Remove token for this device
    user.fcmTokens = user.fcmTokens.filter(token => token.deviceId !== deviceId);
    await user.save();
    
    res.json({
      success: true,
      message: 'FCM token removed successfully'
    });
  } catch (error) {
    console.error('FCM token removal error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
});

module.exports = router;