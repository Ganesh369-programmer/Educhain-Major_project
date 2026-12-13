# DRIFT_GALLERY_INTEGRATION.md

> Read AGENTS.md, docs/SOCIAL_NETWORK.md and docs/FRONTEND_GUIDELINES.md first.
> This file says how to move the standalone "Drift Gallery" demo into Educhain as the `/explore` page.
> Scope: **frontend only**, Social phase **S6**. Do not start it before S1 (posts API) and S4 (feed) exist.

---

## 1. What the demo is (reviewed from the zip)

- Vite + React 18. **No Three.js, no canvas, no GSAP.** It uses plain CSS 3D (`perspective`, `translate3d`, `rotateX/Y`) moved by `requestAnimationFrame`.
- A small pool of card `<div>`s (about 40 to 60) is **recycled**: as you drag, cards that leave the screen are re-used on the other side. So the wall is "infinite" but cheap. Good for performance.
- Files:
  - `Wall.jsx` - the draggable wall (drag, wheel, arrow keys, tilt, blur). **Keep almost as is.**
  - `Lightbox.jsx` - full-size viewer with left info panel and right comments panel.
  - `PhotoInfoPanel.jsx`, `CommentsPanel.jsx`, `photoMeta.js` - **all fake data**.
  - `photos.js`, `usePhotos.js`, `placeholders.js` - photo loading from `public/images`.
  - `styles.css`, `photo-details.css` - styling.

## 2. Problems that must be fixed before it goes into Educhain

| # | Problem in the demo | Why it matters | Fix |
|---|---|---|---|
| 1 | `styles.css` sets `body { overflow: hidden }`, `html, body { height:100% }`, `color-scheme: dark`, and uses generic class names `.card`, `.photo`, `.close`, `.nav`, `.hint`, `.stage`, `.grid`, `.lightbox`, `.headline`, `.vignette` | These **clash with Tailwind and the rest of Educhain**: the whole site would stop scrolling and other `.card` styles would break | Prefix every class with `dg-` (e.g. `.dg-card`). Delete the `html, body`/`body` rules. Put `position: fixed` stage only inside the `/explore` route. Keep CSS variables on `.dg-root`, not `:root` |
| 2 | `body:has(.stage.dragging)` and `body:has(.lightbox.open)` selectors | Reach outside the component | Use a class on the `.dg-root` wrapper instead |
| 3 | `photoMeta.js` invents **people with ages, bios, followers, cameras, locations** | Fake data presented as real. Also shows **age** = personal data. Breaks the "no PII on author card" rule | Delete `photoMeta.js` completely. Show only: display name, role badge, avatar, headline |
| 4 | `CommentsPanel` stores comments in `localStorage` | Comments would be fake and per-browser | Replace with API: `GET/POST /api/social/posts/{id}/comments/`. Anonymous users see "Log in to comment" instead of the input |
| 5 | `PhotoInfoPanel` follow button saves to `localStorage` | Fake follow | Call `POST/DELETE /api/social/follow/{user_id}/`. Hide for anonymous (show "Log in to follow"). Hide on your own posts |
| 6 | Photo id = **array index** (`photoId={index}`) | Index changes when data changes; comments would attach to the wrong post | Use the real `post.id` everywhere. Keep the index only inside the wall for positioning |
| 7 | Photos are `background-image` divs with no text alternative | Not accessible | Add `role="img"` and `aria-label` (author + first words of post) on cards |
| 8 | `usePhotos` preloads **every** image before showing anything | With real data this is slow and wasteful | The page fetches `/api/social/explore/` (thumbnails only). The gallery shows cards as soon as data arrives; no blocking preload |
| 9 | `Wall` calls `e.preventDefault()` on wheel and captures keyboard arrows globally | Fine on its own page, but would trap scrolling/keys if left mounted elsewhere | Mount only on `/explore`. The arrow-key listener must be removed on unmount (it already is) and must ignore keys while an input is focused |
| 10 | Layout shows an image only. Educhain posts can be **text-only or credential-share** | A card with no image would be blank | Card types: image post = thumbnail; text post = styled text tile (first 120 chars on a colour); credential share = certificate tile with issuer, title and status badge (VALID / REVOKED) |
| 11 | Headline "Portrait collection - Faces in motion" and Google Fonts link in `index.html` | Wrong copy; extra network request for the whole site | New headline "Explore Educhain" + short subtitle. Reuse the project's fonts; do not add a font link unless the project already uses it |
| 12 | Lightbox left panel shows "Behind the shot", "Pose tip", camera, lens, etc. | Photography-only content | Remove. Left panel = author card + post text + tags (none in MVP) + like button + report menu. Right panel = real comments |
| 13 | Dark theme only | Educhain may have its own theme | Keep dark for `/explore` (it is a showcase page) but make sure the page header/nav of Educhain stays visible or add a small "Back to Feed" button |

## 3. Target folder structure

```
frontend/src/
  pages/
    ExplorePage.jsx          <- fetches posts, handles loading/error, renders DriftGallery
  components/
    explore/
      DriftGallery.jsx       <- wrapper: owns "which post is open" state
      Wall.jsx               <- from the demo (class names prefixed dg-)
      PostLightbox.jsx       <- from Lightbox.jsx, now shows a real post
      PostAuthorCard.jsx     <- name, role badge, follow button (real API)
      PostComments.jsx       <- real comments from API
      CredentialCard.jsx     <- SHARED with the feed (do not duplicate)
      drift.css              <- merged styles, all classes prefixed dg-
  services/
    socialApi.js             <- getExplorePosts, getComments, addComment, like, follow...
```

Delete: `photos.js`, `usePhotos.js`, `placeholders.js`, `photoMeta.js`, `Headline.jsx` (replace with a tiny header inside `ExplorePage`), the `public/images/*` demo photos.

## 4. Data contract (what `/explore` gives the gallery)

`GET /api/social/explore/?limit=60`

```json
{
  "results": [
    {
      "id": 101,
      "post_type": "IMAGE",
      "thumbnail_url": "/media/posts/thumbs/uuid.jpg",
      "text_preview": "First 120 characters...",
      "author": { "id": 7, "display_name": "Ravi Patil", "role": "STUDENT", "avatar_url": null },
      "like_count": 12,
      "comment_count": 3,
      "credential_card": null
    }
  ],
  "next": "cursor-or-null"
}
```

Rules: no email, no age, no roll number. `credential_card` is only filled for CREDENTIAL_SHARE posts and contains the live status.

`DriftGallery` props: `posts`, `onLoadMore`, `isLoggedIn`, `onToggleFollow`, `onLike`, `onComment`, `onReport`. It must never import `axios`/`fetch` itself.

## 5. Behaviour rules

- Wall needs **at least 3 posts** to look good. If fewer than 3, show the normal feed list with the message "Not enough posts yet for the gallery".
- Wall repeats posts when there are few (the recycled grid reuses them). That is fine, but show a small note "Showing the latest 60 posts".
- Clicking a card opens the lightbox (already: a click with less than 6 px movement). Keep that threshold.
- Lightbox opens by **post id**. Arrow buttons move to next/previous post in the loaded list.
- Respect `prefers-reduced-motion` (the demo already does: it stops drift/tilt/blur). Keep it.
- Touch: keep `touch-action: none` only on the stage, not on the page.
- Escape closes the lightbox. Focus returns to the card/page that opened it.
- Unmount cleanly: cancel the animation frame and remove window listeners (demo does this; do not break it).
- Always show a visible "Switch to Feed" link.
- Report button inside the lightbox calls the report API and is hidden for anonymous users.

## 6. Security and privacy checklist

- Render all text as plain text (React escapes). Never use `dangerouslySetInnerHTML`.
- Image URLs come from the API only. Do not build URLs from user text.
- Do not show author age, email, roll number, or any field not in the data contract.
- Credential status is always read from the API (live). Never cache it in `localStorage`.
- Do not store tokens or comments in `localStorage`.

## 7. Manual test steps (for the human, the agent must NOT run dev servers)

1. Open `/explore` while logged out: wall loads, drag works, click opens a post, comments are visible, "Log in to like/comment/follow" is shown, no input box.
2. Log in as a student: comment box appears. Post a comment, refresh, it is still there (proves it is stored by the API).
3. Follow another user from the lightbox. Open `/feed` Following tab: their posts appear. Unfollow: they disappear.
4. Check the rest of the site still scrolls normally (proves `body overflow` was removed).
5. Open a credential-share post. Revoke that credential as the institution. Reload `/explore`: card shows REVOKED.
6. Resize to phone width: wall is usable, lightbox panels stack.
7. Turn on "reduce motion" in the OS: wall stops drifting.
8. With 0 or 2 posts: fallback message appears, no blank screen, no console error.

## 8. Agent prompt (use at phase S6)

```
Read AGENTS.md, docs/SOCIAL_NETWORK.md, docs/DRIFT_GALLERY_INTEGRATION.md and docs/FRONTEND_GUIDELINES.md first.

TASK (S6): Add the /explore page using the Drift Gallery code I put in frontend/src/_drift_source/ (copy of the demo).

SCOPE: frontend only. Create frontend/src/pages/ExplorePage.jsx, frontend/src/components/explore/*, add `getExplorePosts` and the needed calls in frontend/src/services/socialApi.js, add the route /explore.
DO NOT TOUCH: backend, blockchain, existing pages, global CSS, tailwind config, auth context logic.
Follow section 2 of DRIFT_GALLERY_INTEGRATION.md item by item (all 13 problems).

RULES:
- No dev server, no browser tests, no npm run dev. Only `npm run build` to check for errors.
- Add plain-English comments in the code and give a short "How this works" explanation at the end.
- After the code, list every item of the section 2 table and say Done / Not done.
- Tell me what you did NOT do.

NEGATIVE CASES TO HANDLE FIRST: API error, empty list, fewer than 3 posts, anonymous user, post without image, revoked credential card, very long text, comment failing to save.
HAPPY PATH: wall loads, lightbox opens by post id, comment and follow work for logged-in users.
Finish with exact manual test steps for me.
```

## 9. Out of scope

Video cards, infinite server-side paging beyond "load more", 3D rendering libraries, background music, sharing a post link from the lightbox (can come later).
