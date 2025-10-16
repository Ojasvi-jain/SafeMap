const express = require("express");
const passport = require("passport");
//const GoogleStrategy = require('passport-google-oauth20').Strategy;
const LocalStrategy = require("passport-local").Strategy;
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const router = express.Router();

const User = require("../models/User");
const {
  generateToken,
  hashPassword,
  comparePassword,
  authenticateToken,
} = require("../middleware/auth");

// Rate limiting for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // limit each IP to 5 requests per windowMs
  message: {
    success: false,
    message: "Too many authentication attempts, please try again later.",
  },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // limit each IP to 10 login attempts per windowMs
  message: {
    success: false,
    message: "Too many login attempts, please try again later.",
  },
});

// Configure Passport strategies
// passport.use(new GoogleStrategy({
//   clientID: process.env.GOOGLE_CLIENT_ID,
//   clientSecret: process.env.GOOGLE_CLIENT_SECRET,
//   callbackURL: "/api/auth/google/callback"
// }, async (accessToken, refreshToken, profile, done) => {
//   try {
//     // Check if user already exists with this Google ID
//     let user = await User.findOne({ googleId: profile.id });

//     if (user) {
//       // Update last login
//       user.lastLogin = new Date();
//       await user.save();
//       return done(null, user);
//     }

//     // Check if user exists with same email
//     user = await User.findOne({ email: profile.emails[0].value });

//     if (user) {
//       // Link Google account to existing user
//       user.googleId = profile.id;
//       user.avatar = profile.photos[0]?.value;
//       user.emailVerified = true;
//       user.lastLogin = new Date();
//       await user.save();
//       return done(null, user);
//     }

//     // Create new user
//     user = new User({
//       googleId: profile.id,
//       username: profile.emails[0].value.split('@')[0] + '_' + Date.now(),
//       email: profile.emails[0].value,
//       firstName: profile.name.givenName,
//       lastName: profile.name.familyName,
//       avatar: profile.photos[0]?.value,
//       emailVerified: true,
//       lastLogin: new Date(),
//       notificationSettings: {
//         pushEnabled: true,
//         emailEnabled: true,
//         nearbyIncidents: true,
//         radiusKm: 5,
//         categories: []
//       }
//     });

//     await user.save();
//     done(null, user);
//   } catch (error) {
//     done(error, null);
//   }
// }));

passport.use(
  new LocalStrategy(
    {
      usernameField: "email",
    },
    async (email, password, done) => {
      try {
        const user = await User.findOne({ email: email.toLowerCase() });

        if (!user || !user.password) {
          return done(null, false, { message: "Invalid email or password" });
        }

        const isValidPassword = await comparePassword(password, user.password);

        if (!isValidPassword) {
          return done(null, false, { message: "Invalid email or password" });
        }

        if (!user.isActive) {
          return done(null, false, { message: "Account is deactivated" });
        }

        // Update last login
        user.lastLogin = new Date();
        await user.save();

        done(null, user);
      } catch (error) {
        done(error);
      }
    }
  )
);

passport.serializeUser((user, done) => {
  done(null, user._id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const user = await User.findById(id).select("-password");
    done(null, user);
  } catch (error) {
    done(error);
  }
});

// Email/Password Registration
router.post("/register", authLimiter, async (req, res) => {
  try {
    const { email, password, firstName, lastName, username } = req.body;

    // Validation
    if (!email || !password || !firstName || !lastName) {
      return res.status(400).json({
        success: false,
        message: "Email, password, first name, and last name are required",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long",
      });
    }

    // Check if user already exists
    const existingUser = await User.findOne({
      $or: [{ email: email.toLowerCase() }, { username: username }],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "User with this email or username already exists",
      });
    }

    // Hash password
    const hashedPassword = await hashPassword(password);

    // Create user
    const user = new User({
      email: email.toLowerCase(),
      password: hashedPassword,
      firstName,
      lastName,
      username: username || email.split("@")[0] + "_" + Date.now(),
      emailVerificationToken: crypto.randomBytes(32).toString("hex"),
      notificationSettings: {
        pushEnabled: true,
        emailEnabled: true,
        nearbyIncidents: true,
        radiusKm: 5,
        categories: [],
      },
    });

    await user.save();

    // Generate token
    const token = generateToken(user._id);

    // Remove password from response
    const userResponse = user.toObject();
    delete userResponse.password;
    delete userResponse.emailVerificationToken;

    res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: {
        user: userResponse,
        token,
      },
    });

    // TODO: Send email verification email in production
  } catch (error) {
    console.error("Registration error:", error);
    res.status(500).json({
      success: false,
      message: "Registration failed",
      error: error.message,
    });
  }
});

// Email/Password Login
router.post("/login", loginLimiter, (req, res, next) => {
  passport.authenticate("local", (err, user, info) => {
    if (err) {
      return res.status(500).json({
        success: false,
        message: "Authentication error",
        error: err.message,
      });
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: info?.message || "Authentication failed",
      });
    }

    // Generate token
    const token = generateToken(user._id);

    // Remove password from response
    const userResponse = user.toObject();
    delete userResponse.password;

    res.json({
      success: true,
      message: "Login successful",
      data: {
        user: userResponse,
        token,
      },
    });
  })(req, res, next);
});

// Google OAuth routes
router.get(
  "/google",
  passport.authenticate("google", {
    scope: ["profile", "email"],
  })
);

router.get(
  "/google/callback",
  passport.authenticate("google", { session: false }),
  (req, res) => {
    // Generate token
    const token = generateToken(req.user._id);

    // In production, redirect to your app with token
    // For development, return JSON
    if (process.env.NODE_ENV === "production") {
      res.redirect(`${process.env.FRONTEND_URL}/auth/success?token=${token}`);
    } else {
      const userResponse = req.user.toObject();
      delete userResponse.password;

      res.json({
        success: true,
        message: "Google authentication successful",
        data: {
          user: userResponse,
          token,
        },
      });
    }
  }
);

// Get current user
router.get("/me", authenticateToken, async (req, res) => {
  try {
    res.json({
      success: true,
      data: req.user,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching user data",
      error: error.message,
    });
  }
});

// Update user profile
router.put("/profile", authenticateToken, async (req, res) => {
  try {
    const allowedUpdates = ["firstName", "lastName", "phone", "avatar"];
    const updates = {};

    Object.keys(req.body).forEach((key) => {
      if (allowedUpdates.includes(key)) {
        updates[key] = req.body[key];
      }
    });

    const user = await User.findByIdAndUpdate(req.user._id, updates, {
      new: true,
      runValidators: true,
    }).select("-password");

    res.json({
      success: true,
      message: "Profile updated successfully",
      data: user,
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      message: "Error updating profile",
      error: error.message,
    });
  }
});

// Change password
router.put("/change-password", authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required",
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters long",
      });
    }

    const user = await User.findById(req.user._id);

    if (!user.password) {
      return res.status(400).json({
        success: false,
        message: "Cannot change password for OAuth accounts",
      });
    }

    const isValidPassword = await comparePassword(
      currentPassword,
      user.password
    );

    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect",
      });
    }

    user.password = await hashPassword(newPassword);
    await user.save();

    res.json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error changing password",
      error: error.message,
    });
  }
});

// Update location for notifications
router.put("/location", authenticateToken, async (req, res) => {
  try {
    const { latitude, longitude } = req.body;

    if (!latitude || !longitude) {
      return res.status(400).json({
        success: false,
        message: "Latitude and longitude are required",
      });
    }

    const user = await User.findById(req.user._id);
    user.lastKnownLocation = {
      type: "Point",
      coordinates: [longitude, latitude],
    };
    user.lastLocationUpdate = new Date();

    await user.save();

    res.json({
      success: true,
      message: "Location updated successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error updating location",
      error: error.message,
    });
  }
});

// Logout (mainly for clearing client-side token)
router.post("/logout", authenticateToken, (req, res) => {
  res.json({
    success: true,
    message: "Logged out successfully",
  });
});

// Verify token endpoint
router.post("/verify-token", authenticateToken, (req, res) => {
  res.json({
    success: true,
    message: "Token is valid",
    data: req.user,
  });
});

module.exports = router;
