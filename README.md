# Online Tuition Management System (OTMS)

Modular MVC web application built with **Node.js**, **Express.js**, **EJS**, **Bootstrap 5**, **MySQL**, and **Sequelize ORM**, ready for **Vercel** deployment.

## Implemented Scope

### Common Workflows (Shared)
- **Authentication**: Google OAuth 2.0 (`passport-google-oauth20`) + Email/Password (`bcryptjs` + `express-session` backed by MySQL).
- **Role Management**: `student`, `tutor`, `admin` roles; Google OAuth first-time role selection; profile role switcher for students/tutors.
- **Profile Management**: Update name, phone, area, qualification, subjects, and bio.
- **Admin Activities**: View users, tuition posts, and active tuitions; update user roles; suspend/activate accounts.

### Member 2 — Module 1: Tuition Post & Applications (Feature 5)
- **5.1 Tuition Posts**: Students can create, edit, close, and delete tuition posts with `subject`, `classLevel`, `daysPerWeek`, `offeredMonthlyFee`, `mode`, `location`, and `description`.
- **5.2 Applications & Active Tuition**: Tutors can apply to an open post once (enforced in controller + DB unique index). Students can accept one application, which atomically marks it `accepted`, rejects other pending applications, closes the post, and creates an `ActiveTuition` record.

### Member 1 — Module 1: Trial Class Booking (Feature 1)
- **1.1 Trial Slots**: Tutors can publish, edit, and remove trial class slots with `subject`, `date`, `startTime`, `endTime`, and `mode` (`online` or `home`). Slots must start in the future and end after they start. A booked slot cannot be edited or removed until its booking is declined or cancelled.
- **1.2 Booking & Responses**: Students can book one trial slot per tutor; booking removes the slot from the available list. Tutors can accept or decline a booking (declining puts the slot back), and students can cancel a pending or accepted booking.
  - **Concurrency**: booking runs in a transaction with a row lock, so two students cannot book the same slot at once.
  - **One trial per tutor**: enforced by the database through a unique `activeKey` column on `trial_bookings` (`"<studentId>-<tutorId>"` while a booking is pending, accepted, or completed; `NULL` once declined or cancelled, so a student can retry after a decline or cancellation).
  - **Completed status**: after the class has started, the tutor can mark an accepted booking `completed`, which Member 3's rating feature (12.1) can build on.
- **Pages**: `/discovery/trials` (browse & book), `/discovery/trials/my-bookings` (student), `/discovery/trials/my-slots` and `/discovery/trials/requests` (tutor).
- **Integration**: Account verification (Feature 10.3) and blocking (Feature 9.3) are wired in (see Member 3). Clash detection with other classes (Feature 4.2) is not wired in yet.

### Member 1 — Module 2: Nearby Tutor Map (Feature 2)
- **2.1 Set Location**: A logged-in student or tutor clicks a point on a Leaflet / OpenStreetMap map and saves it. The point is converted into a readable area name (e.g. "Mirpur, Dhaka") with the **OpenStreetMap Nominatim** reverse-geocoding API, and both the coordinates (`latitude`, `longitude` on `users`) and the area name are saved. If Nominatim is unavailable, the coordinates are still saved, the previous area text is kept, and the response says the name could not be looked up.
- **2.2 Nearby Tutors**: Anyone can click the map, choose a radius (1, 2, 5, 10, 20, or 50 km), and see active tutors who have saved a location as markers on the map and as a list sorted by distance. The search uses a bounding-box filter in SQL and an exact Haversine distance check. Clicking a tutor's name opens `/classes/batches?tutorId=<id>`, the list of group batches that tutor offers (Member 4's batch page, filtered by tutor). A logged-in tutor sees the page as a "Set Your Location" page only: no radius, tutor list, or tutor count.
  - **External API layer**: all Nominatim calls live in `src/services/geocodingService.js`, never in a controller. It sends an identifying `User-Agent`, spaces requests at least 1.1 seconds apart (Nominatim allows 1 request per second), and uses a 6-second timeout. No API key is needed. `NOMINATIM_URL` and `NOMINATIM_USER_AGENT` can optionally be set in `.env`.
  - **Privacy**: the nearby search never returns phone, email, or password hash, and a tutor's coordinates are rounded to 3 decimals (about 110 m) in results. A student's location is only ever returned to that student.
  - **Validation**: latitude must be between -90 and 90, longitude between -180 and 180, and the radius greater than 0 and at most 50 km.
- **Pages**: `/discovery/tutors` (map; public).
- **Existing databases**: `sync({ alter: false })` does not add columns to an existing table. Run this once on every database that already has a `users` table (a fresh database does not need it):
  ```sql
  ALTER TABLE users
    ADD COLUMN latitude DECIMAL(10,7) NULL,
    ADD COLUMN longitude DECIMAL(10,7) NULL;
  ```

### Member 3 — Module 1: Private Messaging & Blocking (Feature 9)
- **9.1 Private Messaging**: Students and tutors can send each other text messages (1-2000 characters) and open any conversation to see its full history. There is one conversation per pair of users (unique `userOneId`/`userTwoId` index). The inbox shows the last message and an unread count; the navbar shows the total unread badge. The chat page sends without reloading and polls for new messages every 4 seconds (plain `fetch`, so it works on Vercel without websockets) and marks messages as "Seen" when the other side opens them. A new conversation can only be started between a student and a tutor. "Message" buttons are on trial slots, trial requests, my trial bookings, tuition post / applications, and active tuitions.
- **9.2 Phone Number Visibility (removed)**: Removed on the instructor's request to protect user privacy. A user's phone number is never shown to other users, and `User.toJSON()` strips `phone`, `passwordHash` and `googleId` from every JSON response. Students and tutors contact each other through private messages (9.1) instead.
- **9.3 Blocking**: A user can block / unblock another user (from the chat header or the Blocked Users page). While either side has blocked the other, the following are stopped in both directions: sending messages, tutor applying to the student's tuition post, student accepting the tutor's application, student booking the tutor's trial slot, and the tutor accepting the student's trial booking. The checks are route middlewares in `src/modules/trust/middlewares/blockGuard.js`, plugged into `tuitionRoutes.js` and `trialRoutes.js`, so the other members' controllers are unchanged.
- **Pages**: `/messages` (inbox), `/messages/:id` (conversation), `/messages/with/:userId` (open or start a chat), `/blocks` (blocked users).
- **Integration**: sending a message needs a verified account (Feature 10.3).

### Member 3 — Module 2: Account Verification & Access Control (Feature 10)
- **10.1 Document Upload & Content Check**: On `/verification` a user uploads images of their documents: a **tutor** uploads a certificate **and** a student ID; a **student / guardian** uploads a student ID **or** a guardian's NID. Only JPG and PNG images up to **1 MB** each are accepted. Each image is checked with the **Sightengine** Image Moderation API (`nudity-2.1`, `offensive-2.0`, `gore-2.0`, `violence` models). An image with nudity, offensive, or violent content (score ≥ `SIGHTENGINE_THRESHOLD`, default 0.5) is rejected automatically and the reason is shown, e.g. *"Your Student ID was rejected because it appears to contain nudity or sexual content."*
- **10.2 Name Check & Automatic Decision**: The text in each accepted document is read with the **OCR.space** OCR API and must contain the user's registered name (case, punctuation and word order are ignored; title words such as Md / Mohammad are not required; small OCR mistakes are tolerated). If every document matches, the account is marked **Verified**; otherwise the request is marked **Rejected** with the reason and the user can upload a clearer copy. No manual admin review is needed.
  - **External API layer**: `src/services/sightengineService.js` and `src/services/ocrSpaceService.js`. Keys go in `.env`: `SIGHTENGINE_API_USER`, `SIGHTENGINE_API_SECRET`, `OCR_SPACE_API_KEY`.
  - Images are kept in memory only (`multer.memoryStorage()`) while they are checked; they are not written to disk (this also works on Vercel).
- **10.3 Access Control**: Unverified users can see their dashboard and browse the platform. When they try an action, the `requireVerified` middleware (`src/modules/trust/middlewares/requireVerified.js`) asks them to apply for verification, or to wait if their verification is still pending. It is plugged into: creating / editing tuition posts, applying to a post, accepting an application, paying a fee (Member 2); creating / editing trial slots, booking a slot, accepting a booking (Member 1); sending messages (Member 3); creating / editing and joining a batch (Member 4). Web pages redirect to `/verification` with a message; the API answers `403` with `code: "VERIFICATION_REQUIRED"` or `"VERIFICATION_PENDING"`. The dashboard shows unverified users a link to apply. Admins are not checked.
- **Pages**: `/verification` (status, upload form, latest result).
- **Database**: two new tables, `verification_requests` and `verification_documents`, are created automatically by `sequelize.sync()`. The existing `users.verificationStatus` column (`unverified` / `pending` / `verified`) is used, so no SQL is needed.

### Member 3 — Module 3: Report & Auto-Hide (Feature 11) and Rating, Review & Trust Score (Feature 12)
- **11.1 Report**: A student or tutor can report a **review**, a **tutor listing** or a **message** with a reason (spam, offensive, harassment, fake information, scam / money outside OTMS, or something else with a description). Each user can report the same item only **once** (controller check + unique `reporterId`/`targetType`/`targetId` index). Users cannot report their own content, and only the two people in a conversation can report its messages. Report links: **Report** under each review and **Report Listing** on a tutor's listing (`/tutors/:id`), and **Report** on the other person's messages in a chat. Reports are anonymous to the owner. `/reports/mine` lists the reports a user has sent.
- **11.2 Auto-Hide**: An item is hidden automatically as soon as **three different users** have reported it (`HIDE_THRESHOLD` in `src/modules/trust/helpers/moderation.js`). A hidden review is removed from the tutor's listing and from the average rating; a hidden tutor listing disappears from `/tutors` and its page answers *"This listing is hidden"*; a hidden message is replaced by *"This message was hidden after reports from several users"* for the receiver. A private message can only be seen (and reported) by one other person, so one message can never get three reports: for messages, the reports on **all messages of the same sender** are counted together, and once three different users have reported that sender's messages, every reported message of the sender is hidden. The **owner** still sees their hidden items and why: `/reports/about-me` lists each reported item with its status (*Hidden* or *Visible, 2 of 3 users*) and every reason given; the student's `/reviews` page and the tutor's own listing show a hidden banner with the reasons; the sender sees *"Hidden after reports"* under the message in the chat. Deleting a review also deletes its reports.
- **12.1 Rating & Review**: A student can rate a tutor from **1 to 5 stars** and write a review (3–1000 characters) after a **completed trial class** (the tutor marked the trial booking `completed`, Feature 1.2) or after **attending an online class** of a tuition with the tutor (Feature 14 attendance). One review per trial or per tuition (unique `sourceType`/`sourceId` index). The student can **edit** or **delete** their own review. `/reviews` shows *Waiting for your review* (trials and tuitions that can be reviewed) and the student's own reviews; the tutor's listing also shows a *Review* button to a student who can review that tutor.
- **12.2 Trust Score**: Every tutor gets a trust score out of **100**, calculated from live data each time (`src/modules/trust/helpers/trustScore.js`):

  | Part | Max | How it is earned |
  |---|---|---|
  | Verification status | 25 | 25 if the account is Verified (Feature 10) |
  | Average rating | 30 | average stars ÷ 5 × 30 (hidden reviews do not count) |
  | Completed trial classes | 15 | 3 points per completed trial class, up to 5 |
  | Class attendance rate | 20 | attendance rate of the tutor's finished online classes × 20 (same rule as Feature 14.2) |
  | Reports received | 10 | 10 − 2 per report received on the tutor's listing or messages, never below 0 |

  The score, a level (*Highly trusted* ≥ 80, *Trusted* ≥ 60, *Building trust* ≥ 40, else *New / low trust*) and the full breakdown are shown on the tutor's listing; the tutor list shows each tutor's score and can be sorted by trust score, rating, review count or name.
- **Pages**: `/tutors` (tutor list with trust scores, search and sort), `/tutors/:id` (tutor listing: profile, trust score breakdown, reviews, report and review buttons), `/reviews` (student: reviews to write and own reviews), `/reviews/new`, `/reviews/:id/edit`, `/reports/new?type=review|tutor|message&id=…`, `/reports/mine`, `/reports/about-me`. Links: **Find Tutors → Tutors & Trust Scores** in the navbar, **My Learning → My Reviews** for students, and **My Listing & Trust Score**, **Reports About Me**, **Reports I Sent** in the account menu; the chat header links to a tutor's listing.
- **Database**: three new tables, `tutor_reviews`, `content_reports` and `hidden_content`, are created automatically by `sequelize.sync()`. No SQL is needed and no existing table is changed.
- **Integration**: writing / editing a review and sending a report need a verified account (Feature 10.3). Reviews use Member 1's completed trial bookings (Feature 1) and Member 4's class attendance (Feature 14); the trust score also uses Member 4's attendance data and Member 3's verification status. Styles for these pages are in their own file, `public/css/trust.css`.

### Member 4 — Module 1: Group Batch with Waitlist (Feature 13)
- **13.1 Group Batches**: Tutors can create, edit, and delete a group batch with `subject`, `classLevel`, `schedule`, `feePerStudent`, and `maxSeats` (1-50). Students can browse batches (search by subject), see how many seats are filled, and join a batch while it has a free seat. A student can leave a batch, and the tutor can remove a student. Only the batch's tutor can see the names of the enrolled students.
- **13.2 Waitlist**: When a batch is full, a student joins its waitlist instead and sees their position (#1, #2, ...). When a seat becomes free (a student leaves, the tutor removes a student, or the tutor adds seats), the first student on the waitlist is moved into the batch automatically. The tutor sees the waitlist in order with the date each student joined.
  - **Concurrency**: joining, leaving, and editing run in a transaction with a row lock on the batch, so two students cannot take the last seat at the same time.
  - **No duplicates**: a student can be in a batch or its waitlist only once (controller check + unique `batchId`/`studentId` index on `batch_members` and `batch_waitlist`).
  - **Seats rule**: a tutor cannot set `maxSeats` below the number of students already in the batch.
- **Pages**: `/classes/batches` (browse, join, and the student's "My Waitlist" box), `/classes/batches/mine` (tutor: own batches; student: joined batches and waitlist), `/classes/batches/new` and `/classes/batches/:id/edit` (tutor), `/classes/batches/:id` (details; the tutor also sees students and the waitlist).
- **Integration**: Account verification (Feature 10.3) is wired in: creating, editing and joining a batch need a verified account. Blocking (Feature 9.3) is wired in: a student cannot join a batch of a tutor when either has blocked the other. The batch list and batch page say why before the student presses Join ("You blocked this tutor" with a link to Blocked Users, or "The tutor has blocked you" with a disabled button), a join request answers 403 with the same reason, and a blocked student on the waitlist is skipped when a seat becomes free (the tutor sees a Blocked badge).

### Member 4 — Module 2: Online Live Class & Attendance (Feature 14)
- **14.1 Online Class**: A tutor starts an online class for one of their group batches or active tuitions (Member 2). The server asks the **Digital Samba Embedded API** for a new **private** video room (`src/services/digitalSambaService.js`); the developer key never leaves the server. The batch members, or the tuition's student, see a **Join Class** button. The class runs inside the app: Digital Samba's video page is shown in an iframe on `/classes/live/:id/room`. Every person who opens the room gets a personal join link with a token (the tutor joins as the moderator, a student as a speaker), so the room link alone cannot be shared. When the tutor ends the class, the room is deleted at Digital Samba. A room also closes by itself after 3 hours, and such classes are marked as ended.
- **14.2 Attendance**: A student's attendance is recorded when they press **Join Class** in the app; the room opens only after that, so everyone in the room is counted. Joining again does not count twice (unique `liveClassId`/`studentId` index). The attendance rate is shown for every batch and tuition: the overall rate and each student's rate for the tutor, and the student's own rate for a student. A class counts for a student only if it started after the student joined the batch (or after the tuition started), so a student who joined late is not marked absent for earlier classes.
- **Tables**: `live_classes` (one row per class; it belongs to a batch **or** a tuition: `batchId` or `tuitionId`, never both) and `class_attendance` (one row per student per class). Deleting a batch or tuition deletes its classes and their attendance (`ON DELETE CASCADE`).
- **Pages**: `/classes/live` (all of the user's batches and tuitions, live classes first), `/classes/live/batch/:id` and `/classes/live/tuition/:id` (start / join, attendance by student, class history), `/classes/live/:id/room` (the class). Links: **Live Classes** in the navbar (under **My Learning** / **My Teaching**), **Online Classes** on the batch page, **Online Class** on each active tuition.
- **Integration**: Group batches (Feature 13) and active tuitions (Feature 5) are the two places a class is held. Starting and joining a class need a verified account (Feature 10.3). A student and a tutor who have blocked each other cannot meet in a class (Feature 9.3): joining answers 403 with the reason. The attendance rate is ready for the trust score (Feature 12) and the monthly progress report (Feature 16).
- **Setup**: add `DIGITAL_SAMBA_DEVELOPER_KEY` to `.env` (free account, no card, at https://dashboard.digitalsamba.com/signup, **Team** → Developer key). Without it the app still runs; starting a class shows that the key is missing.

### Member 4 — Module 3: Homework Assignment & Grading (Feature 15) and Monthly Progress Report (Feature 16)
- **15.1 Homework**: A tutor gives homework to one of their group batches or active tuitions with a `title`, `instructions`, a due date and time (`dueAt`, must be in the future) and `totalMarks` (1-100, default 10). The tutor can edit or delete it; the total cannot go below a mark already given, and deleting removes every answer and answer file.
- **15.2 Submission**: A student of the batch or tuition answers as **text**, a **file** (PDF, Word, text, JPG or PNG, up to 2 MB), or both. The student can send again until the answer is graded; a new file replaces the old one, and sending without a file keeps the old file. Files are saved on disk in `uploads/homework` with a random name (not in the database); only the student who sent the file and the tutor can download it.
- **15.3 Grading and late answers**: The tutor sees every answer, who has not sent one yet, and grades each answer with a whole-number mark from 0 to the total and an optional comment. An answer sent after the due time is marked **Late** with how late it was (for example "1 day 2 h late"). The batch or tuition homework page shows a **Homework by Student** table: given, sent, late, missing and average mark (%) for each student (a student sees only their own row). A homework counts for a student only if it was given after the student joined.
- **Returning an answer**: If something is wrong with an answer (for example the file does not open), the tutor can **return** it, even after grading. The answer, its grade and its file are deleted, so the student can send a new one. The tutor can add a reason (up to 500 characters); the student gets it as a message (Member 3's messaging), unless one of them has blocked the other.
- **16.1 Monthly Report**: Every active tuition has a report for each month from its start month. It is worked out from the live data each time: **online classes held and attended** (Feature 14), **homework given, sent, late and the average mark** (Feature 15, homework due in that month), and the **fee status** of that month from Member 2's monthly dues (paid / due / overdue, or "no bill yet"). The report also shows the change from the month before (attendance and marks, in points) and a list of every homework with its mark.
- **16.2 Remarks, Print and Guardian View**: The tutor writes remarks for each month (up to 2000 characters). The student and the tutor can print the report (a **Print** button; the navbar and buttons are hidden on paper). There is no guardian account, so the student makes a **private guardian link** (`/classes/progress/shared/<48-character code>`) that opens that month's report without logging in; the student can stop sharing at any time and the old link stops working.
- **Tables**: `homework` (belongs to a batch **or** a tuition), `homework_submissions` (one answer per student per homework, unique `homeworkId`/`studentId`) and `progress_reports` (only the tutor's remarks and the guardian link code for a tuition and month; the numbers are never stored, so they are always up to date). Deleting a batch or tuition deletes its homework, answers and reports (`ON DELETE CASCADE`).
- **Pages**: `/classes/homework` (all batches and tuitions with homework to grade or to do), `/classes/homework/batch/:id` and `/classes/homework/tuition/:id` (give homework, homework by student, all homework), `/classes/homework/:id` (one homework: answers and grading, or the student's answer form), `/classes/progress` (every tuition with its months), `/classes/progress/:tuitionId/:month` (the report, `month` as `YYYY-MM`). Links: **Homework** and **Progress Reports** in the navbar, **Homework** on the batch page, **Homework** and **Progress Report** on each active tuition.
- **Integration**: Homework is given to group batches (Feature 13) and active tuitions (Feature 5). The report uses class attendance (Feature 14), homework marks (Feature 15) and Member 2's monthly fee dues and payments. Giving, editing and grading homework, sending an answer, writing remarks and making a guardian link need a verified account (Feature 10.3). A student and a tutor who have blocked each other cannot exchange homework (Feature 9.3): the homework page says why and sending answers 403 with the reason.

## Modular Structure (4-Member GitHub Workflow)

```text
otms/
├── api/index.js                  # Vercel serverless entry point
├── server.js                     # Local development entry point
├── vercel.json                   # Vercel routing & build config
├── public/                       # Static CSS & JS
└── src/
    ├── app.js                    # Express app, session, passport, routes
    ├── config/                   # database.js, passport.js
    ├── middlewares/              # authMiddleware.js
    ├── models/index.js           # Sequelize instance & model associations
    ├── services/                 # External API layer (Nominatim, SSLCommerz, Brevo, etc.)
    ├── views/                    # EJS templates (partials, common, tuition)
    └── modules/
        ├── common/               # Shared auth, profile, dashboard, admin
        ├── tuition/              # Member 2 (Module 1 implemented; Modules 2 & 3 go here)
        ├── discovery/            # Member 1 (Modules 1 & 2 implemented: Trial Class Booking, Nearby Tutor Map)
        ├── trust/                # Member 3 (Modules 1, 2 & 3 implemented: Messaging & Blocking, Account Verification, Report & Auto-Hide, Rating, Review & Trust Score)
        └── classes/              # Member 4 (Modules 1, 2 & 3 implemented: Group Batch with Waitlist, Online Live Class & Attendance, Homework & Grading, Monthly Progress Report)
```

## Quick Start (Local)

1. **Create MySQL Database** (e.g. in XAMPP phpMyAdmin):
   ```sql
   CREATE DATABASE otms_db;
   ```
   If you already have an `otms_db` from before Feature 2 (Nearby Tutor Map), add the new location columns once (see *Member 1 — Module 2* above for the SQL).
2. **Configure `.env`**:
   Copy `.env.example` to `.env` and fill in your MySQL and Google OAuth credentials (and the Sightengine / OCR.space keys for account verification, and the Digital Samba developer key for online classes):
   ```bash
   cp .env.example .env
   ```
3. **Install dependencies & run**:
   ```bash
   npm install
   npm run dev
   ```
   Open `http://localhost:3000`.

## Google OAuth Setup
1. Go to [Google Cloud Console](https://console.cloud.google.com/) -> **APIs & Services** -> **Credentials**.
2. Create an **OAuth 2.0 Client ID** (Web application).
3. Add Authorized redirect URI:
   - Local: `http://localhost:3000/auth/google/callback`
   - Production (Vercel): `https://your-vercel-domain.vercel.app/auth/google/callback`
4. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL` into `.env` (and Vercel Environment Variables).

## REST API Endpoints (Member 2 Module 1)
- `GET /api/tuitions/posts` — List tuition posts
- `GET /api/tuitions/posts/:id` — Get single post with applications
- `POST /api/tuitions/posts` — Create post (Student)
- `PUT /api/tuitions/posts/:id` — Edit post (Owner Student)
- `PATCH /api/tuitions/posts/:id/close` — Close post (Owner Student)
- `DELETE /api/tuitions/posts/:id` — Delete post (Owner Student)
- `POST /api/tuitions/posts/:id/apply` — Apply once to open post (Tutor)
- `POST /api/tuitions/applications/:appId/accept` — Accept application & create ActiveTuition (Owner Student)
- `GET /api/tuitions/active` — List active tuitions

## REST API Endpoints (Member 1 Module 1)
All routes are also available as web pages under `/discovery/trials`. Send `Accept: application/json` (or use the `/api/` prefix) to get JSON. Role-protected routes need a logged-in session.

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/discovery/trials` | Any | List available future slots (`?q=subject&mode=online\|home`) |
| GET | `/api/discovery/trials/my-slots` | Tutor | List own slots with active bookings |
| POST | `/api/discovery/trials/slots` | Tutor | Publish a slot (`subject`, `mode`, `date` `YYYY-MM-DD`, `startTime`, `endTime` `HH:MM`) |
| PUT | `/api/discovery/trials/slots/:id` | Tutor | Edit an unbooked own slot |
| DELETE | `/api/discovery/trials/slots/:id` | Tutor | Remove an unbooked own slot |
| POST | `/api/discovery/trials/slots/:id/book` | Student | Book a slot (one per tutor) |
| GET | `/api/discovery/trials/my-bookings` | Student | List own trial bookings |
| PATCH | `/api/discovery/trials/bookings/:id/cancel` | Student | Cancel a pending or accepted booking |
| GET | `/api/discovery/trials/requests` | Tutor | List booking requests for own slots |
| PATCH | `/api/discovery/trials/bookings/:id/accept` | Tutor | Accept a pending booking |
| PATCH | `/api/discovery/trials/bookings/:id/decline` | Tutor | Decline a pending booking (slot becomes available again) |
| PATCH | `/api/discovery/trials/bookings/:id/complete` | Tutor | Mark an accepted booking completed (after the class has started) |

## REST API Endpoints (Member 1 Module 2)
The map page is `/discovery/tutors`. The same routes are also available under `/api/discovery/tutors`. Send `Accept: application/json` to get JSON.

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/discovery/tutors/nearby?lat=&lng=&radius=` | Any | Active tutors within `radius` km (default 5, max 50) of the point, sorted by distance. Each result has `id`, `name`, `area`, `qualification`, `subjects`, `verificationStatus`, rounded `latitude`/`longitude`, and `distanceKm`. If `lat` and `lng` are omitted, the logged-in user's saved location is used. |
| PUT | `/api/discovery/tutors/location` | Student / Tutor | Save the user's location (`latitude`, `longitude`). The point is reverse-geocoded with Nominatim and the area name is stored in `area`. Returns `area` and `areaLookedUp`. |

## REST API Endpoints (Member 3 Module 1)
All routes need a logged-in student or tutor session. Web pages use the same paths without `/api`.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/messages` | Inbox: conversations with last message and unread count |
| GET | `/api/messages/unread-count` | Total unread messages |
| GET | `/api/messages/with/:userId` | Conversation with a user (full history), or empty if none yet |
| POST | `/api/messages/with/:userId` | Send a message to a user (`body`), creating the conversation if needed |
| GET | `/api/messages/:id` | One conversation with full history (marks received messages as read) |
| POST | `/api/messages/:id` | Send a message in a conversation (`body`) |
| GET | `/api/messages/:id/poll?after=<messageId>` | New messages after an id, block state, and last seen id |
| GET | `/api/blocks` | Users you have blocked |
| POST | `/api/blocks/:userId` | Block a user |
| DELETE | `/api/blocks/:userId` | Unblock a user (web form: `POST /blocks/:userId/unblock`) |

## REST API Endpoints (Member 3 Module 2)
Needs a logged-in student or tutor session. The web page is `/verification`.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/verification` | Current `verificationStatus`, required documents for the role, and the latest request with its result |
| POST | `/api/verification` | Upload documents as `multipart/form-data`. Tutor: `certificate` and `studentId` files. Student: `documentType` (`student_id` or `guardian_nid`) and a `document` file. JPG/PNG, max 1 MB each. Returns `201` when verified, `422` with the reason when rejected, `400` for an invalid upload, `409` if already verified or still pending |

Any action route listed under Feature 10.3 answers an unverified user with `403` and `{ "code": "VERIFICATION_REQUIRED" | "VERIFICATION_PENDING", "verifyUrl": "/verification" }`.

## REST API Endpoints (Member 3 Module 3)
Web pages use the same paths without `/api`.

| Method | Endpoint | Who | Description |
|---|---|---|---|
| GET | `/api/tutors?q=&sort=trust\|rating\|reviews\|name` | Public | Tutor list (hidden listings left out) with each tutor's trust score and breakdown |
| GET | `/api/tutors/:id` | Public | One tutor listing: public profile, trust score with breakdown, visible reviews |
| GET | `/api/tutors/:id/trust-score` | Public | Trust score out of 100 with its breakdown (Feature 12.2) |
| GET | `/api/tutors/:id/reviews` | Public | Visible reviews of a tutor and the average rating |
| GET | `/api/reviews` | Student | `pending` (trials / tuitions that can be reviewed) and the student's own `reviews` with `hidden` and the report reasons |
| POST | `/api/reviews` | Student (verified) | Write a review: `sourceType` (`trial` or `tuition`), `sourceId`, `rating` (1–5), `comment`. `409` if this trial / tuition is already reviewed |
| PUT | `/api/reviews/:id` | Student (verified) | Edit your review: `rating`, `comment` (web form: `POST /reviews/:id/edit`) |
| DELETE | `/api/reviews/:id` | Student | Delete your review (web form: `POST /reviews/:id/delete`) |
| GET | `/api/reports/new?type=&id=` | Student / Tutor | Check that an item can be reported; returns the item and the list of reasons |
| POST | `/api/reports` | Student / Tutor (verified) | Report an item: `targetType` (`review`, `tutor`, `message`), `targetId`, `reason` (`spam`, `inappropriate`, `harassment`, `fake`, `scam`, `other`), `details` (needed for `other`). Returns `reportCount` and `hidden`. `409` if you already reported it |
| GET | `/api/reports/mine` | Student / Tutor | Reports you have sent |
| GET | `/api/reports/about-me` | Student / Tutor | Your reported items with `hidden`, `hiddenAt`, the number of reports and every reason (Feature 11.2) |

Messages returned by `/api/messages/...` now also include `hidden` and `reportedByMe`.

## REST API Endpoints (Member 4 Module 1)
All routes are also available as web pages under `/classes/batches`. Send `Accept: application/json` (or use the `/api/` prefix) to get JSON. Role-protected routes need a logged-in session.

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/classes/batches` | Any | List batches with seats filled, seats left, and waitlist count (`?q=subject`, `?tutorId=<id>` for one tutor's batches, linked from the tutor map) |
| GET | `/api/classes/batches/mine` | Student / Tutor | Tutor: own batches. Student: batches joined or waiting for, with position |
| GET | `/api/classes/batches/:id` | Any | One batch. Its tutor also gets the enrolled students and the waitlist in order |
| POST | `/api/classes/batches` | Tutor | Create a batch (`subject`, `classLevel`, `schedule`, `feePerStudent`, `maxSeats`) |
| PUT | `/api/classes/batches/:id` | Tutor | Edit own batch (extra seats are filled from the waitlist) |
| DELETE | `/api/classes/batches/:id` | Tutor | Delete own batch (its students and waitlist are removed) |
| POST | `/api/classes/batches/:id/join` | Student | Join the batch, or its waitlist when the batch is full |
| DELETE | `/api/classes/batches/:id/members/:studentId` | Student / Tutor | Leave the batch (student) or remove a student (tutor); the first waiting student moves in |
| DELETE | `/api/classes/batches/:id/waitlist/:studentId` | Student / Tutor | Leave the waitlist (student) or remove a student from it (tutor) |

## REST API Endpoints (Member 4 Module 2)
All routes are also web pages under `/classes/live`. Every route needs a logged-in student or tutor session. Starting and joining also need a verified account (Feature 10.3).

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/classes/live` | Student / Tutor | All of the user's batches and tuitions with their live class, classes held and attendance rate |
| GET | `/api/classes/live/batch/:id` | Student / Tutor | One batch: live class, attendance by student (a student gets only their own) and class history |
| GET | `/api/classes/live/tuition/:id` | Student / Tutor | The same for one active tuition |
| POST | `/api/classes/live/batch/:id/start` | Tutor | Start a class for own batch (optional `title`); creates a private Digital Samba room. `409` if a class is already live, `502` if Digital Samba fails |
| POST | `/api/classes/live/tuition/:id/start` | Tutor | Start a class for own active tuition |
| POST | `/api/classes/live/:id/join` | Student | Join a live class: records attendance (`201`, or `200` if already recorded) and returns `joinUrl`, the personal room link |
| GET | `/api/classes/live/:id/room` | Student / Tutor | A personal room link (`joinUrl`) for the tutor, or for a student who has joined |
| POST | `/api/classes/live/:id/end` | Tutor | End the class; the Digital Samba room is deleted |

## REST API Endpoints (Member 4 Module 3)
All routes are also web pages under `/classes/homework` and `/classes/progress`. Every route needs a logged-in student or tutor session, except the guardian link. Routes marked *verified* also need a verified account (Feature 10.3).

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/classes/homework` | Student / Tutor | All of the user's batches and tuitions with their homework count, answers to grade (tutor) or homework to do (student) |
| GET | `/api/classes/homework/batch/:id` | Student / Tutor | One batch: all homework and the homework-by-student table (a student gets only their own row). `/tuition/:id` for a tuition |
| POST | `/api/classes/homework/batch/:id` | Tutor, verified | Give homework (`title`, `instructions`, `dueAt`, `totalMarks`). `/tuition/:id` for a tuition |
| GET | `/api/classes/homework/:id` | Student / Tutor | One homework. The tutor gets every answer and who has not sent one; a student gets their own answer and grade |
| PUT | `/api/classes/homework/:id` | Tutor, verified | Edit own homework |
| DELETE | `/api/classes/homework/:id` | Tutor | Delete own homework with its answers and files |
| POST | `/api/classes/homework/:id/submit` | Student, verified | Send or replace an answer: `multipart/form-data` with `answerText` and/or `file`. `201` first time, `200` after; the reply says if it is late |
| PUT | `/api/classes/homework/submissions/:id/grade` | Tutor, verified | Grade an answer (`mark` 0 to the total, optional `comment`) |
| DELETE | `/api/classes/homework/submissions/:id` | Tutor, verified | Return an answer (even a graded one): deletes the answer, its grade and file so the student can send again, and messages the student. Optional `reason`. The web form uses `POST /classes/homework/submissions/:id/return` |
| GET | `/api/classes/homework/submissions/:id/file` | Student / Tutor | Download the answer file (the student who sent it or the tutor) |
| GET | `/api/classes/progress` | Student / Tutor | Every tuition of the user with its report months |
| GET | `/api/classes/progress/:tuitionId/:month` | Student / Tutor | The report for one month (`YYYY-MM`): classes, homework, fee status, change from last month, remarks |
| PUT | `/api/classes/progress/:tuitionId/:month/remarks` | Tutor, verified | Save the remarks (`remarks`, up to 2000 characters) |
| POST | `/api/classes/progress/:tuitionId/:month/share` | Student, verified | Make the private guardian link (returns `shareUrl`) |
| POST | `/api/classes/progress/:tuitionId/:month/unshare` | Student | Stop sharing; the old link stops working |
| GET | `/classes/progress/shared/:token` | Anyone | The guardian view of one month's report (no login) |
