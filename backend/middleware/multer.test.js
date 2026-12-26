const express = require('express');
const request = require('supertest');
const singleUpload = require('./multer');

const TWO_MIB = 2 * 1024 * 1024;

describe('Profile image upload size limit', () => {
  let app;
  let uploadHandler;

  beforeEach(() => {
    app = express();
    // The production middleware normally forwards to the profile controller.
    // Stub that controller so this test never uploads anything to Cloudinary.
    uploadHandler = jest.fn((req, res) => {
      res.status(200).json({ success: true, size: req.file.size });
    });
    app.put('/api/v1/auth/profile', singleUpload, uploadHandler);
  });

  function upload(size, contentType = 'image/png', field = 'file') {
    return request(app).put('/api/v1/auth/profile').attach(
      field,
      Buffer.alloc(size),
      { filename: 'synthetic.png', contentType }
    );
  }

  it.each([1024, TWO_MIB - 1, TWO_MIB])('accepts an image of %i bytes', async (size) => {
    const response = await upload(size).expect(200);
    expect(response.body).toEqual({ success: true, size });
    expect(uploadHandler).toHaveBeenCalledTimes(1);
  });

  it.each([TWO_MIB + 1, 5 * 1024 * 1024])(
    'rejects an oversized image of %i bytes with a structured 400',
    async (size) => {
      const response = await upload(size).expect(400).expect('Content-Type', /json/);
      expect(response.body).toEqual({
        success: false,
        message: 'File is too large. Maximum allowed size is 2MB.',
      });
      expect(uploadHandler).not.toHaveBeenCalled();
      // An oversized upload must not crash/hang the route.
      await upload(1024).expect(200);
      expect(uploadHandler).toHaveBeenCalledTimes(1);
    }
  );

  it('rejects non-images before the controller', async () => {
    const response = await upload(1024, 'text/plain').expect(400).expect('Content-Type', /json/);
    expect(response.body).toEqual({
      success: false,
      message: 'Only image files are allowed',
    });
    expect(uploadHandler).not.toHaveBeenCalled();
  });

  it('rejects an unexpected upload field with a clean JSON error', async () => {
    const response = await upload(1024, 'image/png', 'wrong-field')
      .expect(400).expect('Content-Type', /json/);
    expect(response.body).toEqual({
      success: false,
      message: 'Upload error: Unexpected field',
    });
    expect(uploadHandler).not.toHaveBeenCalled();
  });
});
