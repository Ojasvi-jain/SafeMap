const express = require('express');
const router = express.Router();
const Incident = require('../models/Incident');

// GET /api/heatmap - Get heatmap data for visualization
router.get('/', async (req, res) => {
  try {
    const { 
      bounds, // optional: "minLng,minLat,maxLng,maxLat"
      category,
      status = 'reported,verified,investigating', // default to active incidents
      limit = 500,
      intensity = true
    } = req.query;

    let query = { isPublic: true };
    
    // Filter by status (comma-separated list)
    if (status) {
      const statusList = status.split(',').map(s => s.trim());
      query.status = { $in: statusList };
    }
    
    // Filter by category
    if (category) {
      query.category = category;
    }
    
    // Geospatial bounds filtering
    if (bounds) {
      const [minLng, minLat, maxLng, maxLat] = bounds.split(',').map(Number);
      
      if (minLng && minLat && maxLng && maxLat) {
        query.location = {
          $geoWithin: {
            $geometry: {
              type: 'Polygon',
              coordinates: [[
                [minLng, minLat],
                [maxLng, minLat],
                [maxLng, maxLat],
                [minLng, maxLat],
                [minLng, minLat]
              ]]
            }
          }
        };
      }
    }

    const incidents = await Incident.find(query)
      .limit(parseInt(limit))
      .sort({ reportedAt: -1 })
      .select('location category status priority reportedAt');

    // Transform data for heatmap visualization
    const heatmapData = incidents.map(incident => {
      const point = {
        type: 'Feature',
        properties: {
          category: incident.category,
          status: incident.status,
          priority: incident.priority,
          reportedAt: incident.reportedAt
        },
        geometry: {
          type: 'Point',
          coordinates: incident.location.coordinates
        }
      };

      // Add intensity calculation if requested
      if (intensity === 'true') {
        point.properties.intensity = calculateIncidentIntensity(incident);
      }

      return point;
    });

    // Create GeoJSON FeatureCollection
    const geojson = {
      type: 'FeatureCollection',
      features: heatmapData
    };

    res.json({
      success: true,
      data: geojson,
      meta: {
        total: incidents.length,
        bounds: bounds || null,
        filters: {
          category: category || 'all',
          status: status,
        }
      }
    });
  } catch (error) {
    console.error('Heatmap error:', error);
    res.status(500).json({
      success: false,
      message: 'Error generating heatmap data',
      error: error.message
    });
  }
});

// GET /api/heatmap/clusters - Get clustered data for better performance
router.get('/clusters', async (req, res) => {
  try {
    const { 
      zoom = 10,
      bounds,
      category,
      status = 'reported,verified,investigating'
    } = req.query;

    let query = { isPublic: true };
    
    // Filter by status
    if (status) {
      const statusList = status.split(',').map(s => s.trim());
      query.status = { $in: statusList };
    }
    
    // Filter by category
    if (category) {
      query.category = category;
    }

    // Geospatial bounds filtering
    if (bounds) {
      const [minLng, minLat, maxLng, maxLat] = bounds.split(',').map(Number);
      
      if (minLng && minLat && maxLng && maxLat) {
        query.location = {
          $geoWithin: {
            $geometry: {
              type: 'Polygon',
              coordinates: [[
                [minLng, minLat],
                [maxLng, minLat],
                [maxLng, maxLat],
                [minLng, maxLat],
                [minLng, minLat]
              ]]
            }
          }
        };
      }
    }

    // Aggregation pipeline for clustering
    const zoomLevel = parseInt(zoom);
    const precision = getClusterPrecision(zoomLevel);

    const pipeline = [
      { $match: query },
      {
        $group: {
          _id: {
            // Group by rounded coordinates based on zoom level
            lng: { 
              $round: [
                { $multiply: [{ $arrayElemAt: ['$location.coordinates', 0] }, precision] }, 
                0
              ] 
            },
            lat: { 
              $round: [
                { $multiply: [{ $arrayElemAt: ['$location.coordinates', 1] }, precision] }, 
                0
              ] 
            }
          },
          count: { $sum: 1 },
          categories: { $addToSet: '$category' },
          avgIntensity: { $avg: '$priority' },
          incidents: { $push: '$_id' },
          center: {
            $first: {
              type: 'Point',
              coordinates: [
                { $arrayElemAt: ['$location.coordinates', 0] },
                { $arrayElemAt: ['$location.coordinates', 1] }
              ]
            }
          }
        }
      },
      {
        $project: {
          _id: 0,
          type: 'Feature',
          properties: {
            cluster: true,
            cluster_id: '$_id',
            point_count: '$count',
            point_count_abbreviated: {
              $cond: {
                if: { $gte: ['$count', 1000] },
                then: { $concat: [{ $toString: { $round: [{ $divide: ['$count', 1000] }, 1] } }, 'k'] },
                else: { $toString: '$count' }
              }
            },
            categories: '$categories',
            avgIntensity: '$avgIntensity',
            incidents: '$incidents'
          },
          geometry: {
            type: 'Point',
            coordinates: [
              { $divide: ['$_id.lng', precision] },
              { $divide: ['$_id.lat', precision] }
            ]
          }
        }
      },
      { $sort: { 'properties.point_count': -1 } },
      { $limit: 100 }
    ];

    const clusters = await Incident.aggregate(pipeline);

    res.json({
      success: true,
      data: {
        type: 'FeatureCollection',
        features: clusters
      },
      meta: {
        zoom: zoomLevel,
        precision,
        total: clusters.length
      }
    });
  } catch (error) {
    console.error('Clustering error:', error);
    res.status(500).json({
      success: false,
      message: 'Error generating cluster data',
      error: error.message
    });
  }
});

// Helper function to calculate incident intensity
function calculateIncidentIntensity(incident) {
  const priorityWeights = {
    low: 1,
    medium: 2,
    high: 3,
    critical: 4
  };

  const categoryWeights = {
    emergency: 4,
    crime: 3,
    accident: 2,
    hazard: 2,
    suspicious: 1,
    other: 1
  };

  const statusWeights = {
    reported: 1,
    verified: 2,
    investigating: 3,
    resolved: 0.5,
    false_alarm: 0.1
  };

  // Time decay - more recent incidents have higher weight
  const now = new Date();
  const reportedAt = new Date(incident.reportedAt);
  const daysDiff = (now - reportedAt) / (1000 * 60 * 60 * 24);
  const timeWeight = Math.max(0.1, Math.exp(-daysDiff / 30)); // Exponential decay over 30 days

  const priorityWeight = priorityWeights[incident.priority] || 2;
  const categoryWeight = categoryWeights[incident.category] || 1;
  const statusWeight = statusWeights[incident.status] || 1;

  return Math.min(priorityWeight * categoryWeight * statusWeight * timeWeight, 10);
}

// Helper function to determine clustering precision based on zoom level
function getClusterPrecision(zoom) {
  if (zoom >= 15) return 10000; // Very fine clustering
  if (zoom >= 12) return 1000;  // Fine clustering
  if (zoom >= 9) return 100;    // Medium clustering
  if (zoom >= 6) return 10;     // Coarse clustering
  return 1;                     // Very coarse clustering
}

module.exports = router;