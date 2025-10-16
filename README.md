# SafeMap

A React Native mobile application with Node.js backend for reporting and tracking safety incidents with geolocation features.

## Project Structure

```
SafeMap/
├── backend/          # Node.js + Express API server
│   ├── models/       # MongoDB models
│   ├── routes/       # API routes
│   ├── server.js     # Main server file
│   └── package.json
├── frontend/         # React Native (Expo) app
│   ├── App.js
│   └── package.json
└── README.md
```

## Features

### Backend (Node.js + Express + MongoDB)
- **Incident Model** with GeoJSON location support
- **User Model** with basic authentication fields
- **RESTful API** for incidents and users
- **Geospatial queries** for nearby incidents
- **MongoDB indexing** for performance

### API Endpoints

#### Incidents
- `GET /api/incidents` - Get all incidents with filters (status, category, location)
- `GET /api/incidents/:id` - Get single incident
- `POST /api/incidents` - Create new incident
- `PUT /api/incidents/:id` - Update incident
- `DELETE /api/incidents/:id` - Delete incident
- `GET /api/incidents/nearby/:lat/:lng` - Get nearby incidents

#### Users
- `GET /api/users` - Get all users
- `GET /api/users/:id` - Get single user
- `POST /api/users` - Create new user
- `PUT /api/users/:id` - Update user

#### Heatmap
- `GET /api/heatmap` - Get heatmap data as GeoJSON
- `GET /api/heatmap/clusters` - Get clustered incident data for performance

### Frontend (React Native + Expo)
- Cross-platform mobile app (iOS/Android)
- Ready for map integration and incident reporting

## Getting Started

### Prerequisites
- Node.js (v16 or later)
- MongoDB (local or remote)
- Expo CLI (for React Native development)

### Backend Setup

1. Navigate to the backend directory:
```bash
cd backend
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment variables:
```bash
# Edit .env file
PORT=3000
MONGODB_URI=mongodb://localhost:27017/safemap
NODE_ENV=development
```

4. Start the development server:
```bash
npm run dev
```

The API will be available at `http://localhost:3000`

### Frontend Setup

1. Navigate to the frontend directory:
```bash
cd frontend
```

2. Install dependencies (already done during creation):
```bash
npm install
```

3. Configure Mapbox (Required for map functionality):
   - Get a free access token from [https://account.mapbox.com/](https://account.mapbox.com/)
   - Open `src/components/MapComponent.js`
   - Replace `YOUR_MAPBOX_ACCESS_TOKEN` with your actual token
   - See `MAPBOX_SETUP.md` for detailed instructions

4. Start the development server:
```bash
npm start
```

5. Use Expo Go app on your mobile device to scan the QR code, or:
   - `npm run android` (requires Android Studio)
   - `npm run ios` (requires macOS and Xcode)
   - `npm run web` (runs in browser)

## Data Models

### Incident
```json
{
  "category": "emergency|crime|accident|hazard|suspicious|other",
  "description": "string",
  "location": {
    "type": "Point",
    "coordinates": [longitude, latitude]
  },
  "status": "reported|verified|investigating|resolved|false_alarm",
  "userId": "ObjectId (ref to User)",
  "priority": "low|medium|high|critical",
  "isPublic": "boolean",
  "images": ["string array of URLs"],
  "reportedAt": "Date",
  "resolvedAt": "Date"
}
```

### User
```json
{
  "username": "string",
  "email": "string",
  "password": "string",
  "firstName": "string",
  "lastName": "string",
  "phone": "string",
  "isActive": "boolean"
}
```

## Example API Usage

### Create a User
```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{
    "username": "johndoe",
    "email": "john@example.com",
    "password": "password123",
    "firstName": "John",
    "lastName": "Doe"
  }'
```

### Report an Incident
```bash
curl -X POST http://localhost:3000/api/incidents \
  -H "Content-Type: application/json" \
  -d '{
    "category": "emergency",
    "description": "Traffic accident on Main St",
    "location": {
      "type": "Point",
      "coordinates": [-74.006, 40.7128]
    },
    "userId": "USER_ID_HERE"
  }'
```

### Find Nearby Incidents
```bash
curl "http://localhost:3000/api/incidents/nearby/40.7128/-74.006?radius=1000&limit=10"
```

## Next Steps

1. **Authentication**: Add JWT authentication and authorization
2. **Image Upload**: Implement image storage (AWS S3, Cloudinary)
3. **Push Notifications**: Add real-time incident alerts
4. **Map Integration**: Integrate with React Native Maps
5. **Real-time Updates**: Add WebSocket support for live incident updates
6. **Admin Panel**: Build web admin interface

## Development Commands

### Backend
```bash
npm start      # Start production server
npm run dev    # Start development server with nodemon
```

### Frontend
```bash
npm start      # Start Expo development server
npm run android # Run on Android device/emulator
npm run ios    # Run on iOS device/simulator (macOS only)
npm run web    # Run in web browser
```