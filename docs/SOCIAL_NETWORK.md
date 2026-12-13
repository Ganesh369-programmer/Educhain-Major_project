# SOCIAL_NETWORK.md

> Read AGENTS.md first. This file is the source of truth for the **Educhain Social Network** (LinkedIn-style) feature.
> Project rules in AGENTS.md always win. The social layer is **off-chain only**. Nothing about posts goes on the blockchain.

---

## 1. Goal (in plain words)

Let students, universities/institutions and companies publish posts and see each other's posts. A student can **share a verified certificate** in a post, and anyone who sees it can check live that it is still VALID.

The unique part (vs LinkedIn): a certificate in a post is **not a screenshot**. It is a live card that checks the blockchain each time.

---

## 2. Decisions already made (do not re-discuss)

1. MVP = **text + image posts**. Video is a **future version**.
2. **Anyone can view** public posts and verified credentials without logging in.
3. **Login required** to: post, like, comment, report.
4. Start with **general posts**. **Job postings come later.**
5. Two views of posts:
   - `/feed` = normal vertical feed (main page).
   - `/explore` = the 3D "Drift Gallery" draggable wall (visual discovery).
6. Simple "follow" is recommended (see Open Questions). If not decided, build the feed as "all recent public posts".

---

## 3. Non-negotiable rules

- No PII on-chain (nothing from this feature goes on-chain).
- Author cards show **display name, role badge (Student / University / Company), avatar, headline**. Never show email, phone, age, date of birth, roll number.
- Shared certificates follow the same rules as the public profile: only **ACTIVE** or clearly labelled **REVOKED** status shown, fields limited by `visible_fields`, nothing beyond what the student chose.
- Student can only share a credential **they own** (claimed). Check in Django, not in the frontend.
- Private student profiles stay private. Posting does not force a profile to become public; the post card shows only what is allowed.
- Moderation actions (hide post) go through the real API with an admin role, not Django admin edits.
- Uploaded images: type and size checked on the server.

---

## 4. Roles and permissions

| Action | Anonymous | Student | Institution (approved) | Company/Recruiter | Admin |
|---|---|---|---|---|---|
| View public feed/post | Yes | Yes | Yes | Yes | Yes |
| View shared credential card | Yes | Yes | Yes | Yes | Yes |
| Create post | No | Yes | Yes | Yes | Yes |
| Like / comment | No | Yes | Yes | Yes | Yes |
| Report | No | Yes | Yes | Yes | Yes |
| Share own credential | No | Yes | No | No | No |
| Edit/delete own post | No | Yes | Yes | Yes | Yes |
| Hide any post / handle reports | No | No | No | No | Yes |

Institutions that are not APPROVED cannot post as "University" (they can browse). Show a "Verified issuer" badge only for APPROVED institutions.

---

## 5. Post types (MVP)

1. **TEXT**: up to 1,000 characters.
2. **IMAGE**: text + 1 to 4 images (max 3 MB each, jpg/png/webp).
3. **CREDENTIAL_SHARE**: text (optional) + a reference to one credential. Shows a live "credential card".

Future (do not build): VIDEO, JOB_POSTING, POLL.

### Credential card (what it shows)

- Title/course, issuer name, issue date, **live status badge**: VALID / REVOKED / ISSUER_WARNING (use same logic as the verification endpoint).
- Button "Verify" -> opens `/verify/{credential_id}`.
- If the credential is revoked later, the card automatically changes to REVOKED (it is computed live, never stored in the post).

---

## 6. Database changes (keep consistent with DATABASE_SCHEMA.md)

New app suggestion: `backend/apps/social/`.

- `SocialProfile`: user (OneToOne), display_name, avatar, headline (max 120), bio (max 500). Created automatically with the user. Separate from `StudentProfile` visibility.
- `Post`: author (FK user), post_type, body, credential (FK nullable, only for CREDENTIAL_SHARE), status (VISIBLE, HIDDEN_BY_ADMIN, DELETED), created_at, updated_at.
- `PostImage`: post (FK), image, thumbnail, order.
- `Like`: post (FK), user (FK). Unique together (post, user).
- `Comment`: post (FK), author (FK), body (max 500), status, created_at.
- `Report`: reporter (FK), target_type (POST/COMMENT), target_id, reason, status (OPEN, REVIEWED, ACTIONED), created_at. Unique per (reporter, target).
- `Follow` (optional): follower (FK), following (FK). Unique together. No self-follow.

Indexes: `Post(created_at)`, `Post(author, created_at)`.

---

## 7. API endpoints (add to API_SPECIFICATION.md)

Public (no login, read-only):
- `GET /api/social/posts/` - paginated feed (cursor or page, 20 per page, newest first)
- `GET /api/social/posts/{id}/`
- `GET /api/social/posts/{id}/comments/`
- `GET /api/social/users/{id}/` - public social profile card
- `GET /api/social/explore/` - lighter payload for the 3D gallery (id, thumbnail, author name, short text)

Login required:
- `POST /api/social/posts/` (text/image/credential share)
- `PATCH/DELETE /api/social/posts/{id}/` (owner only; delete = soft delete)
- `POST/DELETE /api/social/posts/{id}/like/`
- `POST /api/social/posts/{id}/comments/`
- `DELETE /api/social/comments/{id}/` (owner or admin)
- `POST /api/social/reports/`
- `PUT /api/social/me/` - edit my social profile
- Optional: `POST/DELETE /api/social/follow/{user_id}/`

Admin only:
- `GET /api/social/reports/`
- `POST /api/social/posts/{id}/hide/` and `/unhide/`
- `POST /api/social/reports/{id}/resolve/`

Important behaviour:
- Never return HIDDEN/DELETED posts to non-admins. Return 404.
- Feed response for CREDENTIAL_SHARE posts includes `credential_card` with live status, filtered by the student's `visible_fields`.
- Paginate everything. No unbounded lists.

---

## 8. Frontend pages

- `/feed` - post composer (if logged in), list of posts, like/comment, report menu. Anonymous users see posts and a "Log in to like" prompt.
- `/explore` - Drift Gallery view. Reads `/api/social/explore/`. Clicking a card opens the same post detail modal used in the feed.
- `/posts/:id` - single post (shareable link).
- `/u/:id` - social profile page with that user's posts.
- "Share to feed" button on the student's credential page (opens composer with the credential preselected).
- Admin: "Reports" tab in the admin portal.

Frontend rules: Tailwind, reuse existing components and auth context, build only (no dev server/browser tests by the agent).

### Drift Gallery integration notes
- Keep the gallery as its own component folder (e.g. `frontend/src/components/explore/DriftGallery`). It receives posts as **props**, it never fetches data itself.
- Replace its dummy/static data with the API response.
- Use **thumbnails** (not full images) in the wall. Load full image only in the detail modal.
- Cap the wall at ~60-100 items per load, with "load more" on drag-end.
- Provide a "Switch to Feed" link for users on weak devices; respect `prefers-reduced-motion`.
- The wall is decoration for discovery; the Feed remains the main, accessible view.

---

## 9. Moderation and safety

- Report button on every post/comment. Reasons: Spam, Abuse, Fake credential claim, Other.
- Admin sees reports, can hide a post. Hiding never deletes data (soft status).
- A user who posts a credential is only showing a verified record. If someone claims "I have a degree" in plain text, that is just text; the UI should make credential cards visually distinct from plain claims so people trust the **verified card**, not the words.
- Rate limits: posts 10/hour, comments 30/hour, likes 120/hour per user, reports 10/day.
- Strip HTML from text (store as plain text; React will escape on render).
- Image upload: verify with Pillow, strip EXIF (removes GPS), re-encode, create thumbnail, UUID filenames.
- No links preview fetching (avoids SSRF). Show links as plain text for MVP.

---

## 10. Tests (NEGATIVE first)

1. Anonymous POST/like/comment/report -> 401.
2. Student shares a credential they do not own -> 403/404.
3. Student shares an unclaimed or REVOKED credential -> allowed only per rule: REVOKED cannot be newly shared; unclaimed not shareable.
4. Post with body > 1,000 chars, 5 images, wrong file type, 4 MB image -> 400.
5. Non-owner edits/deletes post -> 403.
6. Non-admin calls hide/report-resolve -> 403.
7. Hidden/deleted post requested by normal user -> 404.
8. Duplicate like, duplicate report -> no duplicates (idempotent / 409).
9. Pending institution tries to post as University -> 403.
10. Credential card never exposes fields outside `visible_fields`; never exposes email/roll no.
11. Rate limit returns 429.
12. Credential revoked after sharing -> card shows REVOKED on next fetch.

Happy path:
13. Create text post, image post, credential-share post; feed returns them newest first with pagination.
14. Like/unlike, comment, delete own comment.
15. Admin hides post -> disappears from feed.
16. Explore endpoint returns thumbnails and counts only.

---

## 11. Build phases

- **S1 - Backend core:** `social` app, models, Post + image upload + feed + post detail, public read. Tests.
- **S2 - Interactions:** likes, comments, reports, rate limits, admin hide/resolve. Tests.
- **S3 - Credential share card:** share endpoint + live status card, ownership checks. Tests. (**Use Antigravity: touches credential rules.**)
- **S4 - Frontend Feed:** `/feed`, composer, post detail, login prompts for anonymous users.
- **S5 - Social profile + share button:** `/u/:id`, "Share to feed" on student credentials.
- **S6 - Explore (Drift Gallery):** integrate wall with `/api/social/explore/`.
- **S7 - Admin reports tab + hardening.**

Prerequisite: **Bulk issuance phase B3** (claimed/unclaimed credentials) should be done before S3, because sharing requires a claimed credential.

---

## 12. Out of scope (do NOT build now)

Video posts, job postings, direct messages, notifications, hashtags, search, link previews, groups, stories, algorithmic ranking, any on-chain storage of posts.
