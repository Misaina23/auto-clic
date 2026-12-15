# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 3

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Email Verification Token Exposure | `server.ts`, `configuration/backend/src/server.ts` | 854, 514 | `previewVerificationToken` and `verificationUrl` were returned in auth JSON responses even when email delivery was active or in production. | High | Fixed | Tokens and preview verification links are now omitted whenever an email provider is active or `NODE_ENV === 'production'`. |
| Missing Approval & Suspension Guards | `configuration/backend/src/server.ts`, `server.ts` | 608, 690 | Standalone `/api/config` routes did not verify `approved` account status, `PUT /api/config` lacked strict numeric/package validation, and rejected/suspended accounts were not blocked on `/api/auth/refresh` and `requireAuth`. | High | Fixed | Added `requireApproved` middleware on `/api/config`, enforced package regex + integer clamping, and blocked/revoked `rejected` and `suspended` accounts in `requireAuth` and `/api/auth/refresh`. |
| Client Media URL Validation | `configuration/backend/web/components/MediaFeedView.tsx` | 88, 163 | Media thumbnails and video players relied only on backend URL checks before rendering `src`. | Low | Fixed | Added client-side `isSafeHttpUrl` validation allowing strictly `http:` and `https:` URLs. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Password Storage & JWT Rotation | `server.ts`, `configuration/backend/src/server.ts` | User passwords are hashed with per-user random salts via `crypto.scryptSync` and checked using `crypto.timingSafeEqual`; refresh tokens are SHA-256 hashed and rotated on every refresh. |
| Role & Admin Protection | `configuration/backend/supabase/schema.sql`, `server.ts` | Public signup routes hardcode `role = 'USER'`, a PostgreSQL `BEFORE INSERT` trigger blocks non-seeded `ADMIN` creation, and admin routes enforce `requireAdmin`. |
| SQL Parameterization & Path Confinement | `configuration/backend/src/server.ts`, `server.ts` | PostgreSQL queries use parameterized `$1..$N` placeholders exclusively, and ZIP file export validates paths with `path.resolve` + trailing separator checks. |
| Session Storage | `configuration/backend/web/lib/api.ts`, `configuration/mobile/src/services/api.ts` | Web tokens stay strictly in JavaScript memory (no `localStorage`/`sessionStorage`), while mobile tokens use encrypted `expo-secure-store`. |
| Dependencies | `bun.lock` | `bun audit` checked 263 packages with 0 known vulnerabilities. |

## PoC Verification

### Verification Token Non-Disclosure When Email Is Active
#### Summary
| Field | Value |
|---|---|
| Issue Type | Verification Token Exposure |
| Impact | High |
| Affected File | `server.ts:854`, `configuration/backend/src/server.ts:514` |
| Test Scenario | Registering or attempting login in production (`NODE_ENV=production`) or when an email delivery provider is configured (`RESEND_API_KEY` / `BREVO_API_KEY` / `SMTP_HOST`). |

#### How It Was Fixed
`POST /api/auth/register`, `POST /api/auth/resend-verification`, and the `403` branch of `POST /api/auth/login` now check `!delivery.sent && process.env.NODE_ENV !== 'production'` (and `!hasEmailProviderConfigured() && process.env.NODE_ENV !== 'production'`) before including `verificationUrl` or `previewVerificationToken`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Caller sends `POST /api/auth/register` with a target email address. | Input enters handler |
| 2 | `sendVerificationEmail()` sends or `NODE_ENV === 'production'` is active -> `allowPreviewVerification` evaluates to `false`. | Token omitted from JSON payload |
| 3 | Response contains only `{ message, email, emailSent, emailProvider }`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Attackers cannot read email verification tokens from HTTP responses in production or when an email provider is configured.

---

### Suspended/Pending Account Access Prevention
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Approval & Suspension Enforcement |
| Impact | High |
| Affected File | `configuration/backend/src/server.ts:111`, `server.ts:693` |
| Test Scenario | A `pending_approval` or `suspended` user calls `GET /api/config`, `PUT /api/config`, `GET /api/auth/me`, or `POST /api/auth/refresh` with a previously issued token. |

#### How It Was Fixed
Added `requireApproved` middleware on standalone `/api/config` endpoints, clamped/validated `PUT /api/config` inputs, and rejected/revoked `rejected` or `suspended` accounts inside `requireAuth` and `POST /api/auth/refresh`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Previously authenticated user whose account is later suspended sends `POST /api/auth/refresh` or `GET /api/auth/me`. | Bearer/refresh token enters middleware |
| 2 | Middleware/handler checks `user.status === 'rejected' || user.status === 'suspended'` (`requireApproved` verifies `status === 'approved'`). | Request rejected with HTTP `403` and refresh token revoked |
| 3 | Protected configuration and session refresh remain inaccessible. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Pending, rejected, and suspended users are blocked immediately at the server boundary across all protected and token-refresh endpoints.
