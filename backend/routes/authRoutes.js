const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post('/register', authController.registerUser);
router.post('/login', authController.loginUser);

const recovery = require('../controllers/passwordResetController');
const limits = require('../middleware/limits');
router.post('/forgot-password', limits.forgot, recovery.validateEmail, limits.email, recovery.request);
router.post('/reset-password', limits.reset, recovery.reset);

module.exports = router;
