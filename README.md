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
- **Pending integration**: `requireVerified` in `trialRoutes.js` is a no-op placeholder for Member 3's verification middleware (Feature 10.3). Blocking (Feature 9.3) and clash detection with other classes (Feature 4.2) are not wired in yet.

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
        ├── trust/                # Member 3 workspace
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
