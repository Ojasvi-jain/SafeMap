const cron = require('node-cron');
const mongoose = require('mongoose');
const Incident = require('../models/Incident');
const User = require('../models/User');

class RiskScoringWorker {
  constructor() {
    this.isRunning = false;
    this.lastRun = null;
  }

  // Start the risk scoring worker
  start() {
    // Run every 10 minutes: */10 * * * *
    cron.schedule('*/10 * * * *', () => {
      this.processRiskScoring();
    });

    // Also run once at startup after a delay
    setTimeout(() => {
      this.processRiskScoring();
    }, 5000);

    console.log('Risk scoring worker started - runs every 10 minutes');
  }

  async processRiskScoring() {
    if (this.isRunning) {
      console.log('Risk scoring already in progress, skipping...');
      return;
    }

    this.isRunning = true;
    const startTime = new Date();

    try {
      console.log('🔍 Starting risk scoring analysis...');

      // 1. Calculate incident risk scores
      await this.calculateIncidentRiskScores();

      // 2. Calculate area risk scores
      await this.calculateAreaRiskScores();

      // 3. Update user risk exposure
      await this.updateUserRiskExposure();

      // 4. Cleanup old risk data
      await this.cleanupOldRiskData();

      this.lastRun = new Date();
      const duration = this.lastRun - startTime;

      console.log(`✅ Risk scoring completed in ${duration}ms`);
    } catch (error) {
      console.error('❌ Risk scoring error:', error);
    } finally {
      this.isRunning = false;
    }
  }

  // Calculate risk scores for individual incidents
  async calculateIncidentRiskScores() {
    try {
      const incidents = await Incident.find({
        status: { $in: ['reported', 'verified', 'investigating'] },
        reportedAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } // Last 30 days
      });

      const bulkOperations = [];

      for (const incident of incidents) {
        const riskScore = this.calculateIndividualRiskScore(incident);
        
        bulkOperations.push({
          updateOne: {
            filter: { _id: incident._id },
            update: { 
              $set: { 
                riskScore,
                lastRiskCalculation: new Date()
              }
            }
          }
        });
      }

      if (bulkOperations.length > 0) {
        await Incident.bulkWrite(bulkOperations);
        console.log(`📊 Updated risk scores for ${bulkOperations.length} incidents`);
      }
    } catch (error) {
      console.error('Error calculating incident risk scores:', error);
    }
  }

  // Calculate risk score for a single incident
  calculateIndividualRiskScore(incident) {
    let score = 0;

    // Base severity weights
    const categoryWeights = {
      emergency: 10,
      crime: 8,
      accident: 6,
      hazard: 7,
      suspicious: 4,
      other: 2
    };

    // Priority weights
    const priorityWeights = {
      critical: 4,
      high: 3,
      medium: 2,
      low: 1
    };

    // Status weights (recent incidents are riskier)
    const statusWeights = {
      reported: 1.0,
      verified: 1.2,
      investigating: 1.1,
      resolved: 0.3,
      false_alarm: 0.1
    };

    // Base score from category
    score += categoryWeights[incident.category] || 2;

    // Multiply by priority
    score *= priorityWeights[incident.priority] || 2;

    // Multiply by status
    score *= statusWeights[incident.status] || 1;

    // Time decay factor (more recent = higher risk)
    const hoursAgo = (Date.now() - incident.reportedAt) / (1000 * 60 * 60);
    const timeFactor = Math.max(0.1, Math.exp(-hoursAgo / 72)); // Exponential decay over 3 days
    score *= timeFactor;

    // Normalize to 0-100 scale
    score = Math.min(100, Math.max(0, score));

    return Math.round(score * 10) / 10; // Round to 1 decimal place
  }

  // Calculate risk scores for geographic areas
  async calculateAreaRiskScores() {
    try {
      // Define grid size (roughly 1km x 1km squares)
      const gridSize = 0.009; // Approximately 1km in degrees

      // Get all active incidents from last 7 days
      const incidents = await Incident.find({
        status: { $in: ['reported', 'verified', 'investigating'] },
        reportedAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
        riskScore: { $exists: true }
      });

      // Group incidents by grid squares
      const gridAreas = new Map();

      incidents.forEach(incident => {
        const [lng, lat] = incident.location.coordinates;
        const gridLng = Math.floor(lng / gridSize) * gridSize;
        const gridLat = Math.floor(lat / gridSize) * gridSize;
        const gridKey = `${gridLng},${gridLat}`;

        if (!gridAreas.has(gridKey)) {
          gridAreas.set(gridKey, {
            lng: gridLng + gridSize / 2,
            lat: gridLat + gridSize / 2,
            incidents: [],
            totalRisk: 0,
            categories: new Set()
          });
        }

        const area = gridAreas.get(gridKey);
        area.incidents.push(incident);
        area.totalRisk += incident.riskScore || 0;
        area.categories.add(incident.category);
      });

      // Calculate area risk scores
      const areaRiskData = [];
      gridAreas.forEach((area, gridKey) => {
        const avgRisk = area.totalRisk / area.incidents.length;
        const incidentDensity = area.incidents.length;
        const categoryDiversity = area.categories.size;

        // Area risk combines average risk, density, and category diversity
        let areaRisk = avgRisk * Math.log(incidentDensity + 1) * Math.sqrt(categoryDiversity);
        areaRisk = Math.min(100, Math.max(0, areaRisk));

        areaRiskData.push({
          gridKey,
          coordinates: [area.lng, area.lat],
          riskScore: Math.round(areaRisk * 10) / 10,
          incidentCount: incidentDensity,
          avgIncidentRisk: Math.round(avgRisk * 10) / 10,
          categories: Array.from(area.categories),
          lastUpdated: new Date()
        });
      });

      // Store area risk data (in a real implementation, you might want a separate collection)
      console.log(`📍 Calculated risk scores for ${areaRiskData.length} grid areas`);
      
      // For now, we'll just log the high-risk areas
      const highRiskAreas = areaRiskData.filter(area => area.riskScore > 50);
      if (highRiskAreas.length > 0) {
        console.log(`🚨 ${highRiskAreas.length} high-risk areas identified`);
      }

    } catch (error) {
      console.error('Error calculating area risk scores:', error);
    }
  }

  // Update user risk exposure based on their location and nearby incidents
  async updateUserRiskExposure() {
    try {
      const users = await User.find({
        isActive: true,
        lastKnownLocation: { $exists: true },
        'notificationSettings.nearbyIncidents': true
      }).select('_id lastKnownLocation notificationSettings');

      let updatedUsers = 0;

      for (const user of users) {
        const radiusMeters = (user.notificationSettings.radiusKm || 5) * 1000;
        const [userLng, userLat] = user.lastKnownLocation.coordinates;

        // Find nearby incidents from last 7 days
        const nearbyIncidents = await Incident.find({
          location: {
            $near: {
              $geometry: {
                type: 'Point',
                coordinates: [userLng, userLat]
              },
              $maxDistance: radiusMeters
            }
          },
          status: { $in: ['reported', 'verified', 'investigating'] },
          reportedAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
          riskScore: { $exists: true }
        });

        if (nearbyIncidents.length > 0) {
          // Calculate user's risk exposure
          const avgRisk = nearbyIncidents.reduce((sum, inc) => sum + (inc.riskScore || 0), 0) / nearbyIncidents.length;
          const incidentDensity = nearbyIncidents.length;
          
          // Risk exposure combines average risk and density
          let riskExposure = avgRisk * Math.log(incidentDensity + 1);
          riskExposure = Math.min(100, Math.max(0, riskExposure));

          // Update user's risk exposure
          await User.findByIdAndUpdate(user._id, {
            $set: {
              riskExposure: Math.round(riskExposure * 10) / 10,
              nearbyIncidentCount: incidentDensity,
              lastRiskUpdate: new Date()
            }
          });

          updatedUsers++;
        }
      }

      console.log(`👥 Updated risk exposure for ${updatedUsers} users`);

    } catch (error) {
      console.error('Error updating user risk exposure:', error);
    }
  }

  // Clean up old risk calculation data
  async cleanupOldRiskData() {
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      // Remove risk scores from old resolved incidents
      const result = await Incident.updateMany(
        {
          status: { $in: ['resolved', 'false_alarm'] },
          resolvedAt: { $lt: thirtyDaysAgo }
        },
        {
          $unset: { 
            riskScore: '',
            lastRiskCalculation: ''
          }
        }
      );

      if (result.modifiedCount > 0) {
        console.log(`🧹 Cleaned up risk data for ${result.modifiedCount} old incidents`);
      }

    } catch (error) {
      console.error('Error cleaning up old risk data:', error);
    }
  }

  // Get current status
  getStatus() {
    return {
      isRunning: this.isRunning,
      lastRun: this.lastRun,
      uptime: this.lastRun ? Date.now() - this.lastRun : null
    };
  }

  // Manual trigger (for testing/admin use)
  async triggerManualRun() {
    if (this.isRunning) {
      throw new Error('Risk scoring is already running');
    }
    
    console.log('🔧 Manual risk scoring triggered');
    await this.processRiskScoring();
  }
}

// Update the Incident model to include risk score fields
const updateIncidentSchema = async () => {
  try {
    // Add risk score fields to existing incidents
    await Incident.updateMany(
      { riskScore: { $exists: false } },
      { 
        $set: { 
          riskScore: 0,
          lastRiskCalculation: new Date()
        } 
      }
    );

    // Add risk exposure fields to existing users
    await User.updateMany(
      { riskExposure: { $exists: false } },
      { 
        $set: { 
          riskExposure: 0,
          nearbyIncidentCount: 0,
          lastRiskUpdate: new Date()
        } 
      }
    );

  } catch (error) {
    console.error('Error updating schemas for risk scoring:', error);
  }
};

// Initialize and export
const riskScoringWorker = new RiskScoringWorker();

// Update schemas when the worker starts
updateIncidentSchema();

module.exports = riskScoringWorker;