const express = require('express');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const {
  userRegisterSchema,
  userLoginSchema,
  userUpdateSchema,
  verifyEmailSchema,
  resendOtpSchema,
  forgotPasswordRequestSchema,
  forgotPasswordVerifySchema,
  resetPasswordSchema
} = require('../utils/validationSchemas');
const authController = require('../controllers/authController');

const singleUpload = require('../middleware/multer');

// server.js mounts the shared auth limiter for both API aliases.
// Do not apply it again here: that would charge two hits per request.
const router = express.Router();
const currencyMiddleware = require('../middleware/currencyConverter.middleware');

router.post('/register', currencyMiddleware, validate(userRegisterSchema), authController.register);
router.post('/login', currencyMiddleware, validate(userLoginSchema), authController.login);
router.post('/verify-email', currencyMiddleware, validate(verifyEmailSchema), authController.verifyEmail);
router.post('/resend-otp', validate(resendOtpSchema), authController.resendEmailOtp);
router.post('/forgot-password', validate(forgotPasswordRequestSchema), authController.requestPasswordReset);
router.post('/forgot-password/verify', validate(forgotPasswordVerifySchema), authController.verifyPasswordResetOtp);
router.post('/forgot-password/reset', validate(resetPasswordSchema), authController.resetPassword);
router.post('/logout', authController.logout);
router.post('/refresh', authController.refresh);
router.get('/me', protect, authController.me);
router.put('/profile', protect, singleUpload, validate(userUpdateSchema), authController.updateProfile);
router.delete('/account', protect, authController.deleteAccount);

module.exports = router;
