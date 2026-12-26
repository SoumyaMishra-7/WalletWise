const multer = require('multer');
const storage = multer.memoryStorage();
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const oversized = (res) => res.status(400).json({
    success: false,
    message: 'File is too large. Maximum allowed size is 2MB.'
});

const upload = multer({
    storage,
    limits: {
        // Busboy signals LIMIT_FILE_SIZE when it reaches the boundary,
        // so allow one extra byte to accept exactly 2 MiB and reject more.
        fileSize: MAX_UPLOAD_BYTES + 1
    },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
                cb(new Error('Only image files are allowed'), false);
        }
    }
});

/**
 * Wraps multer's single-file upload to return a structured JSON error
 * instead of an unhandled exception when MulterError occurs.
 *
 * Handles:
 *   LIMIT_FILE_SIZE → 400 "File is too large. Maximum allowed size is 2MB."
 *   Other MulterErrors → 400 with multer's message
 *   Non-image files → 400 "Only image files are allowed."
 */
const singleUpload = (req, res, next) => {
    upload.single('file')(req, res, (err) => {
        if (!err) {
            if (req.file && req.file.size > MAX_UPLOAD_BYTES) return oversized(res);
            return next();
        }

        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return oversized(res);
            }
            return res.status(400).json({
                success: false,
                message: `Upload error: ${err.message}`
            });
        }

        // Non-multer errors (e.g. file type rejection)
        return res.status(400).json({
            success: false,
            message: err.message || 'File upload failed.'
        });
    });
};

module.exports = singleUpload;
