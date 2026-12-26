# Abyss password recovery

## Configure the service

1. Run `npm ci` separately in `backend` and `frontend` using a current Node.js release compatible with Vite and Mongoose. Keep the existing database URL, signing secret and provider keys. Use `backend/.env.example` as a reference. Never overwrite a working environment file.
2. Configure the backend variables below in the deployment secret store or local `backend/.env`. Use the Brevo SMTP login and SMTP key and a verified sender. Keep credentials out of Vite variables. Disable email link tracking for reset messages to avoid forwarding the token through a tracking service.
3. Set `FRONTEND_URL` to the public HTTPS origin of the React app. The Abyss Render deployment uses `https://abyss-frontend.onrender.com`. This setting also controls CORS. Recovery requires an explicit HTTPS origin in every environment. Set `NODE_ENV=production` in production. Set frontend `VITE_API_URL` before building if the API uses another origin. It should exclude `/api/v1`.
4. Run `npm run build` in frontend. Serve the resulting dist directory with SPA fallback to index.html on /forgot-password and /reset-password. Forward API requests separately. Start the API with `npm start` from backend. Keep request bodies and Authorization headers out of proxy and monitoring logs.
5. Use a controlled test account to confirm delivery, the sender address, link handling, old password rejection, new login and revocation on a second device. SMTP verification alone does not confirm inbox delivery.

```dotenv
FRONTEND_URL=https://your-frontend.example
PASSWORD_RESET_TTL_MINUTES=15
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<Brevo SMTP login>
SMTP_PASS=<Brevo SMTP key>
SMTP_FROM=<verified sender address>
```

Nodemailer requires STARTTLS on port 587. The reset lifetime accepts whole minutes from 1 to 60 and defaults to 15. Invalid configuration produces a generic service error without blocking ordinary login.

## Database rollout

Back up the database as usual. No data rewrite or reset is required. Existing user records and JWTs without tokenVersion behave as version zero. The first successful reset increments the stored version. Deploy the updated auth middleware to all API instances before enabling recovery so older servers cannot continue accepting revoked JWTs.

Mongoose declares a sparse index on the token digest. Where automatic index creation is disabled, run this once in mongosh against the application database using the default User collection.

```js
db.users.createIndex({ passwordResetTokenHash: 1 }, { sparse: true })
```

Do not add a TTL index to users. Expiration is checked during redemption. Expired digests may remain until overwritten. Both recovery fields are excluded from default queries and cleared after successful use. Learning sessions are unchanged.

## Request handling

- POST /api/v1/auth/forgot-password takes an email. Well-formed requests get the same 202 acknowledgement for known and unknown users. The response precedes account lookup and delivery. A new request replaces any older digest. A failed SMTP send clears only its own digest. Monitor recovery-delivery events using the request ID.
- The email contains a 32-byte random value encoded as hex in a URL fragment. The database stores its SHA-256 digest. The frontend removes the fragment and holds the token in memory. After refreshing the reset page, reopen the original email.
- POST /api/v1/auth/reset-password accepts token, password and confirmPassword. New passwords require at least 8 Unicode code points, including one punctuation character or symbol, and at most 72 UTF-8 bytes. Existing passwords still work for login. A conditional MongoDB update checks the digest and expiry again after bcrypt, consumes the token, saves the password hash and increments tokenVersion in one write.
- JWT verification uses the existing user lookup. Old JWTs fail on subsequent protected requests. An already open stream or third-party WebSocket may continue until disconnected. Recovery signs out the current browser and syncs logout across tabs. JWTs remain in localStorage, so keep the application protected against script injection.
- Per 15 minutes, the API permits five recovery requests per IP, three per normalized email and ten reset attempts per IP. Email throttling returns the same acknowledgement. The existing overall auth limit also applies. Configure TRUST_PROXY_HOPS only for a known proxy topology. Limits are process-local. Multiple replicas need a shared limiter. Delivery runs in the Node process after the response and can be lost on restart. Use a durable worker for deployments that suspend execution after a response.
