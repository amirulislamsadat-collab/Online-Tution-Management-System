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
- **Pending integration**: `requireVerified` in `trialRoutes.js` is a no-op placeholder for Member 3's verification middleware (Feature 10.3). Clash detection with other classes (Feature 4.2) is not wired in yet. Blocking (Feature 9.3) is wired in (see Member 3).

### Member 3 — Module 1: Private Messaging & Blocking (Feature 9)
- **9.1 Private Messaging**: Students and tutors can send each other text messages (1-2000 characters) and open any conversation to see its full history. There is one conversation per pair of users (unique `userOneId`/`userTwoId` index). The inbox shows the last message and an unread count; the navbar shows the total unread badge. The chat page sends without reloading and polls for new messages every 4 seconds (plain `fetch`, so it works on Vercel without websockets) and marks messages as "Seen" when the other side opens them. A new conversation can only be started between a student and a tutor. "Message" buttons are on trial slots, trial requests, my trial bookings, tuition post / applications, and active tuitions.
- **9.2 Phone Number Privacy**: A user's phone number is shown to the other side only while an `ActiveTuition` between them has status `active` — in the chat header, on the Active Tuitions page, and via `GET /api/contacts/:userId`. `User.toJSON()` strips `phone`, `passwordHash` and `googleId`, so no other JSON endpoint leaks them.
- **9.3 Blocking**: A user can block / unblock another user (from the chat header or the Blocked Users page). While either side has blocked the other, the following are stopped in both directions: sending messages, tutor applying to the student's tuition post, student accepting the tutor's application, student booking the tutor's trial slot, and the tutor accepting the student's trial booking. The checks are route middlewares in `src/modules/trust/middlewares/blockGuard.js`, plugged into `tuitionRoutes.js` and `trialRoutes.js`, so the other members' controllers are unchanged.
- **Pages**: `/messages` (inbox), `/messages/:id` (conversation), `/messages/with/:userId` (open or start a chat), `/blocks` (blocked users).
- **Pending integration**: `requireVerified` in `messageRoutes.js` is a no-op until Feature 10.3 (Module 2).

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
        ├── discovery/            # Member 1 (Module 1 implemented: Trial Class Booking)
        ├── trust/                # Member 3 (Module 1 implemented: Messaging & Blocking)
        └── classes/              # Member 4 workspace
```

## Quick Start (Local)

1. **Create MySQL Database** (e.g. in XAMPP phpMyAdmin):
   ```sql
   CREATE DATABASE otms_db;
   ```
2. **Configure `.env`**:
   Copy `.env.example` to `.env` and fill in your MySQL and Google OAuth credentials:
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
| GET | `/api/contacts/:userId` | Other user's phone — returned only when a tuition between you is active |
| GET | `/api/blocks` | Users you have blocked |
| POST | `/api/blocks/:userId` | Block a user |
| DELETE | `/api/blocks/:userId` | Unblock a user (web form: `POST /blocks/:userId/unblock`) |
