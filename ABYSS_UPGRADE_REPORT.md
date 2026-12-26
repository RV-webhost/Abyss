# Abyss upgrade report

## Changes

Login, registration, forgot password and reset password share one responsive form with explicit labels, password visibility controls and inline feedback. JWT remains the only application authentication mechanism. New links expire after 15 minutes by default. See [setup and rollout](PASSWORD_RECOVERY_SETUP.md) for API details, configuration, database indexing and operational limitations.

The dark workspace keeps the desktop video, transcript and tutor layout. Narrow screens use collapsible source and account controls, a 16:9 video stage and switchable Tutor and Transcript panels. Landscape tablets use side-by-side space. Both panels stay mounted. Long code scrolls inside the message. Quiz options wrap and retain selection. Short viewports can scroll, and the capture dialog uses native dialog focus and dismissal. The unused planning screen, its template and its route were removed.

## File inventory

| Change | Files |
| --- | --- |
| Added backend | backend/.env.example, backend/controllers/passwordResetController.js, backend/services/authValidation.js, backend/services/emailService.js, backend/services/passwordResetService.js, backend/test/passwordReset.test.js |
| Updated backend | backend/controllers/authController.js, backend/middleware/authMiddleware.js, backend/middleware/limits.js, backend/models/userModel.js, backend/routes/authRoutes.js, backend/test/chat.test.js, backend/package.json, backend/package-lock.json |
| Added frontend | frontend/src/services/authValidation.js, frontend/test/passwordReset.test.js |
| Updated frontend | frontend/index.html, frontend/package-lock.json, frontend/src/App.jsx, frontend/src/components/Auth.jsx, frontend/src/components/AbyssListener.jsx, frontend/src/components/MicroQuiz.jsx, frontend/src/context/AuthContext.jsx, frontend/src/index.css, frontend/src/pages/Abyss.jsx, frontend/src/services/api.js |
| Removed | backend/views/roadmap.ejs, frontend/src/pages/Roadmap.jsx |
| Added documentation | PASSWORD_RECOVERY_SETUP.md, ABYSS_UPGRADE_REPORT.md |

The existing backend environment file and untracked review were preserved. Nodemailer is the only added direct runtime dependency. Compatible updates to semver and HTML parsing dependencies cleared production audit findings.

## Verification

- Baseline passed 10 backend tests, 4 frontend tests and lint.
- Final backend suite passed 15 tests with npm test inside backend. Database calls, email delivery and provider calls used test doubles. Real bcrypt and JWT code ran. Coverage includes concurrent reset requests, expiry, malformed input, throttles, delivery failure, legacy JWT handling and revoked credentials.
- Final frontend suite passed 6 tests with node --test frontend/test/*.test.js from the repository root. Frontend lint and production build passed. Vite warned about the approximately 1.19 MB minified JavaScript bundle.
- npm audit --omit=dev found zero known production vulnerabilities in the root, backend and frontend after updates. Git whitespace checks passed.
- Brevo authentication succeeded over STARTTLS. No email was sent and no live MongoDB data was modified.
- Temporary Playwright Core checks in headless Edge used the production build. Checked registration and recovery at 320px, reset fragment removal, login, streamed quiz selection, dialog open and Escape, source controls, transcript panel switching, logout, generated WebM playback and simulated WebSocket continuity. The API, YouTube iframe and capture provider were simulated.
- Workspace overflow and iframe ratio checks passed at 320×568, 360×800, 375×667, 390×844, 430×932, 480×850, 568×320, 768×1024, 820×1180, 932×430, 1024×768, 1280×720, 1366×768, 1440×900 and 1920×1080.
- The local transcription endpoint rejected an anonymous request (401) and issued a live Deepgram grant (200) with a signed test JWT and mocked user lookup. The frontend WebSocket URL accepted that grant. No audio was transmitted.

## Remaining checks

Test delivery to a controlled mailbox, real MongoDB redemption on staging, live AI and YouTube, and physical mobile keyboards and screen sharing. Live speech recognition remains unverified. Tab audio availability depends on browser capabilities. Registration retains its existing duplicate-email response. Anti-enumeration changes cover the recovery endpoints.
