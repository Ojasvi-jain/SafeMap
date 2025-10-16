const admin = require('firebase-admin');
const User = require('../models/User');
const Incident = require('../models/Incident');

// Initialize Firebase Admin SDK
// In production, use service account key from environment or Google Cloud
let firebaseInitialized = false;

const initializeFirebase = () => {
  if (firebaseInitialized) return;

  try {
    // For development - you'll need to add your Firebase service account key
    // Option 1: Use service account key file
    if (process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
      const serviceAccount = require(process.env.FIREBASE_SERVICE_ACCOUNT_PATH);
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
    }
    // Option 2: Use environment variables
    else if (process.env.FIREBASE_PROJECT_ID) {
      admin.initializeApp({
        credential: admin.credential.applicationDefault(),
        projectId: process.env.FIREBASE_PROJECT_ID
      });
    }
    // Option 3: Development mode (notifications will be logged instead)
    else {
      console.log('Firebase not configured - notifications will be logged to console');
      return;
    }

    firebaseInitialized = true;
    console.log('Firebase Admin initialized successfully');
  } catch (error) {
    console.error('Firebase initialization error:', error);
  }
};

class NotificationService {
  constructor() {
    initializeFirebase();
  }

  // Send push notification to specific users
  async sendNotification(userIds, notification, data = {}) {
    try {
      const users = await User.find({
        _id: { $in: userIds },
        isActive: true,
        'notificationSettings.pushEnabled': true,
        fcmTokens: { $exists: true, $not: { $size: 0 } }
      });

      const tokens = [];
      users.forEach(user => {
        user.fcmTokens.forEach(tokenData => {
          tokens.push(tokenData.token);
        });
      });

      if (tokens.length === 0) {
        console.log('No FCM tokens found for notification');
        return { success: true, sent: 0 };
      }

      // If Firebase is not initialized, just log
      if (!firebaseInitialized) {
        console.log('📱 NOTIFICATION (Development):', {
          recipients: users.length,
          tokens: tokens.length,
          notification,
          data
        });
        return { success: true, sent: tokens.length, development: true };
      }

      const message = {
        notification: {
          title: notification.title,
          body: notification.body,
          icon: notification.icon || '/icon-192x192.png'
        },
        data: {
          ...data,
          timestamp: Date.now().toString()
        },
        tokens
      };

      const response = await admin.messaging().sendMulticast(message);

      // Clean up invalid tokens
      if (response.failureCount > 0) {
        await this.cleanupInvalidTokens(response.responses, tokens, users);
      }

      console.log(`Notification sent to ${response.successCount} devices`);
      return {
        success: true,
        sent: response.successCount,
        failed: response.failureCount
      };

    } catch (error) {
      console.error('Notification error:', error);
      return { success: false, error: error.message };
    }
  }

  // Send notification for new nearby incident
  async sendNearbyIncidentNotification(incident) {
    try {
      const [lng, lat] = incident.location.coordinates;
      
      // Find users who want nearby incident notifications
      const nearbyUsers = await User.find({
        isActive: true,
        'notificationSettings.nearbyIncidents': true,
        'notificationSettings.pushEnabled': true,
        lastKnownLocation: {
          $near: {
            $geometry: {
              type: 'Point',
              coordinates: [lng, lat]
            },
            $maxDistance: 50000 // 50km max - we'll filter by user's preference
          }
        }
      }).select('_id notificationSettings lastKnownLocation fcmTokens');

      const eligibleUsers = nearbyUsers.filter(user => {
        // Check if incident is within user's preferred radius
        const userRadius = (user.notificationSettings.radiusKm || 5) * 1000; // Convert to meters
        const distance = this.calculateDistance(
          user.lastKnownLocation.coordinates,
          incident.location.coordinates
        );

        if (distance > userRadius) return false;

        // Check if user wants notifications for this category
        const userCategories = user.notificationSettings.categories || [];
        return userCategories.length === 0 || userCategories.includes(incident.category);
      });

      if (eligibleUsers.length === 0) {
        console.log('No eligible users for nearby incident notification');
        return { success: true, sent: 0 };
      }

      const notification = {
        title: `⚠️ ${incident.category.charAt(0).toUpperCase() + incident.category.slice(1)} Nearby`,
        body: incident.description.length > 100 
          ? incident.description.substring(0, 97) + '...'
          : incident.description
      };

      const data = {
        type: 'nearby_incident',
        incidentId: incident._id.toString(),
        category: incident.category,
        latitude: lat.toString(),
        longitude: lng.toString()
      };

      return await this.sendNotification(
        eligibleUsers.map(u => u._id),
        notification,
        data
      );

    } catch (error) {
      console.error('Nearby incident notification error:', error);
      return { success: false, error: error.message };
    }
  }

  // Send notification for incident status updates
  async sendIncidentStatusNotification(incident, oldStatus) {
    try {
      // Only notify the incident reporter
      const notification = {
        title: `Incident Status Updated`,
        body: `Your ${incident.category} report is now ${incident.status}`
      };

      const data = {
        type: 'incident_status_update',
        incidentId: incident._id.toString(),
        oldStatus,
        newStatus: incident.status
      };

      return await this.sendNotification([incident.userId], notification, data);
    } catch (error) {
      console.error('Status update notification error:', error);
      return { success: false, error: error.message };
    }
  }

  // Register FCM token for user
  async registerFCMToken(userId, tokenData) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      // Remove existing token for this device if exists
      user.fcmTokens = user.fcmTokens.filter(
        token => token.deviceId !== tokenData.deviceId
      );

      // Add new token
      user.fcmTokens.push({
        ...tokenData,
        lastUsed: new Date()
      });

      // Keep only the 5 most recent tokens per user
      user.fcmTokens = user.fcmTokens
        .sort((a, b) => b.lastUsed - a.lastUsed)
        .slice(0, 5);

      await user.save();
      console.log(`FCM token registered for user ${userId}`);
      return { success: true };
    } catch (error) {
      console.error('FCM token registration error:', error);
      return { success: false, error: error.message };
    }
  }

  // Update user's notification settings
  async updateNotificationSettings(userId, settings) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      user.notificationSettings = {
        ...user.notificationSettings,
        ...settings
      };

      await user.save();
      return { success: true, settings: user.notificationSettings };
    } catch (error) {
      console.error('Notification settings update error:', error);
      return { success: false, error: error.message };
    }
  }

  // Clean up invalid FCM tokens
  async cleanupInvalidTokens(responses, tokens, users) {
    const invalidTokens = [];
    
    responses.forEach((response, index) => {
      if (!response.success) {
        const errorCode = response.error?.code;
        if (errorCode === 'messaging/invalid-registration-token' || 
            errorCode === 'messaging/registration-token-not-registered') {
          invalidTokens.push(tokens[index]);
        }
      }
    });

    if (invalidTokens.length > 0) {
      await User.updateMany(
        { 'fcmTokens.token': { $in: invalidTokens } },
        { $pull: { fcmTokens: { token: { $in: invalidTokens } } } }
      );
      console.log(`Cleaned up ${invalidTokens.length} invalid FCM tokens`);
    }
  }

  // Calculate distance between two coordinates in meters
  calculateDistance([lng1, lat1], [lng2, lat2]) {
    const R = 6371000; // Earth's radius in meters
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lng2 - lng1) * Math.PI / 180;

    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

    return R * c;
  }

  // Clean up old FCM tokens (run periodically)
  async cleanupOldTokens() {
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      await User.updateMany(
        {},
        { 
          $pull: { 
            fcmTokens: { 
              lastUsed: { $lt: thirtyDaysAgo } 
            } 
          } 
        }
      );

      console.log('Old FCM tokens cleaned up');
    } catch (error) {
      console.error('Token cleanup error:', error);
    }
  }
}

module.exports = new NotificationService();