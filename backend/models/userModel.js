const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    tokenVersion: { type: Number, default: 0 },
    passwordResetTokenHash: { type: String, select: false, index: true, sparse: true },
    passwordResetExpiresAt: { type: Date, select: false },
}, { timestamps: true });

// Query updates bypass save hooks, so recovery uses the same hash function explicitly.
userSchema.statics.hashPassword = password => bcrypt.hash(password, 10);
userSchema.pre('save', async function () {
    if (!this.isModified('password')) return;
    this.password = await this.constructor.hashPassword(this.password);
});

userSchema.methods.matchPassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
