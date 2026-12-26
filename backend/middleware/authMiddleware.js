const jwt = require('jsonwebtoken');
const User = require('../models/userModel');

async function protect(req, res, next) {
  const reject = () => res.status(401).json({ success: false, message: 'Not authorized' });
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') || '');
  if (!match) return reject();
  let claims;
  try {
    claims = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return reject();
  }
  if (!Number.isInteger(claims.exp) || typeof claims.id !== 'string' ||
      !/^[a-f\d]{24}$/i.test(claims.id)) return reject();
  req.user = await User.findById(claims.id).select('_id tokenVersion').lean();
  if (!req.user || (claims.tokenVersion ?? 0) !== (req.user.tokenVersion ?? 0)) return reject();
  next();
}

module.exports = { protect };
