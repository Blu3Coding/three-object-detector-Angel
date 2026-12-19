<<<<<<< HEAD
# three-object-detector-Angel
=======
# Three-model object detection website

Node.js website on Vercel. The three detectors (M1 rubiks, M2 wallet, M3 Coins; plus an optional combined fallback) run **in the browser**
with ONNX Runtime Web. Serverless functions in `api/` handle accounts and saved records, stored in **Supabase (Postgres)**.

```
api/index.js      all /api/* routes (auth, users, detections, feedback, models)
lib/db.js         Supabase REST adapter (production) / JSON file (local development only)
lib/auth.js       scrypt password hashing + signed session cookie
models.json       model list, class IDs, model information and evaluation metrics
public/           pages (login, dashboard, detect, history, analytics, performance, models, admin) + ONNX models
db/schema.sql     tables, relationships and access rules
tests/            automated API tests (npm test)
```

## Run locally
```
node local.cjs            # http://localhost:3000  (Node 22+; no npm install needed, there are no dependencies)
npm test
```
Without Supabase variables the API uses `.data/db.json` (local only; the app refuses this mode on Vercel).
To test against Supabase locally, copy `.env.example` to `.env` and fill it in.

## Database (Supabase)
1. Create a free project at supabase.com. 2. SQL Editor > paste `db/schema.sql` > Run.
3. Project Settings > API: copy the **Project URL** and the **service_role** key (server-side only, never put it in `public/`).

## Deploy (GitHub + Vercel)
1. Push this folder to a GitHub repository. 2. vercel.com > Add New Project > import the repo. Framework preset: **Other**; leave build settings empty
(`vercel.json` serves `public/` and routes `/api/*` to `api/index.js`).
3. Environment variables (Settings > Environment Variables): `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SESSION_SECRET` (long random string), `ADMIN_EMAIL` (optional).
4. Deploy, open the URL, register. **The first account created, or the one matching `ADMIN_EMAIL`, becomes the administrator**; everyone else is a regular user.

## Access rules
| Action | Regular user | Administrator |
|---|---|---|
| Register, log in, detect, save, download | yes | yes |
| View / delete detection history | own records | own, and all users with "All users" |
| Submit feedback | on own records | on any record; sees all feedback |
| List users, change roles, delete accounts | **403 denied** | yes (not their own account) |

## Where each required feature lives
| # | Feature | Implemented in | How to demonstrate |
|---|---|---|---|
| 1 | Dashboard | `index.html`, `dashboard.js` | Run a detection, then compare "Saved runs" / "Objects" with the record |
| 2 | Authentication | `login.html`, `api/index.js` (`auth/*`) | Register, log out, open `/history.html` signed out: redirected to login |
| 3 | User management | `admin.html`, `admin.js`, `users/*` | Admin changes a role or deletes a test account; the same URL as a regular user shows 403 |
| 4 | Model selection | `detect.html` selector, `models.json` | Pick M1, M2, M3; class list under the selector changes |
| 5 | Image upload | `detect.js` `addFiles` | Choose one photo, Detect |
| 6 | Camera detection | `detect.js` `camStart`, `liveLoop` | Camera tab, Start, move an object in and out of view |
| 7 | Multiple images | `detect.js` (file input `multiple`) | Select 2+ photos; one card per image, zero-detection ones included |
| 8 | Box visualisation | `common.js` `drawBoxes` | Label and score are drawn on each box |
| 9 | Confidence threshold | slider; `Detector.run` keeps all boxes >= 5%, the slider filters | Move the slider on a finished result |
| 10 | Object counting | card summary `Coins ×3` | Count boxes on the image |
| 11 | History | `history.html`, `detections` routes | Open a record: model, date, time, classes, counts |
| 12 | Search / filter | `history.js` `apply` | Search box, model, class, date range |
| 13 | Analytics | `analytics.html` | Pick a class or dates; the table lists record IDs behind each value |
| 14 | Model performance | `performance.html`, `models.json` `metrics` | Fill metrics from Midterm item 18 |
| 15 | Inference time | `detector.js` `run`, shown per result | See note below |
| 16 | Download results | "Download annotated image" button | Open the PNG |
| 17 | Reports | History: "Export CSV", "Print / save as PDF" | Uses the current filters |
| 18 | Feedback | "Report incorrect detection" (needs a saved record) | Reopen the record in History: feedback is listed |
| 19 | No-object message | result card | Run a photo with no target |
| 20 | Database | Supabase tables `users`, `detections`, `feedback` | Close the browser, log in again, open the record |
| 21 | Responsive | `style.css` | Resize / phone |
| 22 | Error handling | file checks in `detect.js`, camera errors, API errors | Upload a .txt, deny the camera |
| 23 | Model information | `models.html`, `models.json` `info` | Compare with Midterm records |
| 24 | GitHub | this repository | Commit history |
| 25 | Vercel | public URL | Fresh browser: log in, run all three models |

**Inference time (feature 15):** timing starts just before the image is resized and converted to a tensor and stops after boxes are decoded and filtered
(`Detector.run`). It excludes loading the model file and includes no network time, because detection runs in the browser. The first run per model is
slower only in total wall-clock time because the model downloads once; the reported milliseconds are not affected.

## Before you submit
`models.json` holds the model information and evaluation metrics shown on the Models and Performance pages; update it if you retrain or re-evaluate.
>>>>>>> 3cae57e (Initial commit)
