const router = require('express').Router();
const { protect } = require('../middleware/authMiddleware');
const limits = require('../middleware/limits');

router.post('/token', protect, limits.transcription, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) return res.status(503).json({ success: false, message: 'Transcription is not configured.' });

  try {
    const result = await fetch('https://api.deepgram.com/v1/auth/grant', {
      method: 'POST',
      headers: { Authorization: 'Token ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl_seconds: 30 }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) {
      console.error({ requestId: req.id, stage: 'transcription-grant', status: result.status });
      const message = [401, 403].includes(result.status)
        ? 'Transcription authorization failed. The administrator must configure a key with token grant permission.'
        : 'Transcription temporarily unavailable.';
      return res.status(503).json({ success: false, message });
    }
    const { access_token, expires_in } = await result.json();
    if (typeof access_token !== 'string' || !access_token || access_token === key)
      throw new Error('Invalid grant');
    return res.json({ success: true, access_token, expires_in });
  } catch {
    console.error({ requestId: req.id, stage: 'transcription-grant' });
    return res.status(503).json({ success: false, message: 'Transcription temporarily unavailable.' });
  }
});

module.exports = router;
