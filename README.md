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
        ├── discovery/            # Member 1 workspace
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
