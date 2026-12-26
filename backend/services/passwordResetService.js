const { randomBytes, createHash } = require('node:crypto');
const User = require('../models/userModel');
const emailService = require('./emailService');

const digest = token => createHash('sha256').update(token).digest('hex');
const clearToken = { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 };

async function issue(email, config) {
  const token = randomBytes(32).toString('hex');
  const passwordResetTokenHash = digest(token);
  const passwordResetExpiresAt = new Date(Date.now() + config.minutes * 60000);
  const user = await User.findOneAndUpdate({ email }, {
    $set: { passwordResetTokenHash, passwordResetExpiresAt },
  }, { projection: { email: 1 } });
  if (!user) return;
  try {
    await emailService.sendReset(user.email, token, config);
  } catch (error) {
    // A slower failed delivery must never clear a newer link.
    await User.updateOne({ _id: user._id, passwordResetTokenHash }, { $unset: clearToken });
    throw error;
  }
}

async function consume(token, password) {
  const passwordResetTokenHash = digest(token);
  const filter = () => ({ passwordResetTokenHash, passwordResetExpiresAt: { $gt: new Date() } });
  if (!await User.exists(filter())) return false;
  const hash = await User.hashPassword(password);
  // Recheck expiration after bcrypt. Only one concurrent request can match.
  const result = await User.updateOne(filter(), {
    $set: { password: hash }, $unset: clearToken, $inc: { tokenVersion: 1 },
  });
  return result.modifiedCount === 1;
}

module.exports = { issue, consume };
