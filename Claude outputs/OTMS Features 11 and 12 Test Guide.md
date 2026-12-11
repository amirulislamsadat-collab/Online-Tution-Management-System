# OTMS: Test Guide for Features 11 and 12 (Member 3, Module 3)

Covers: **11.1 Report**, **11.2 Auto-Hide**, **12.1 Rating & Review**, **12.2 Trust Score**.
Each test has an ID, the steps, and the expected result. Tick them off as you go.

---

## 0. Before you start

### 0.1 Run the app
```
git pull origin main          # (or just use your otms-push folder)
npm install
npm run dev
```
XAMPP MySQL must be running. On first start the server creates three new tables by itself: `tutor_reviews`, `content_reports`, `hidden_content`. Nothing else to install, no new `.env` keys.

### 0.2 Accounts you need

You need **several users logged in at the same time**. Use different browser profiles, or Chrome + Edge + Firefox, or just log out and log in. (Normal windows and one incognito window are two separate sessions; two incognito windows share one.)

| Name | Role | Verified? | Used for |
|---|---|---|---|
| **Tutor A** | tutor | yes | The tutor being reviewed, reported, scored |
| **Tutor B** | tutor | yes | Second tutor (empty profile, comparisons) |
| **S1** | student | yes | Writes the reviews |
| **S2** | student | yes | Has a tuition + attended class; reporter |
| **S3** | student | yes | Reporter |
| **S4** | student | yes | Reporter |
| **S5** | student | **no** | Tests the "must verify first" rule |

Sign up each one at `/auth/signup`, using easy emails like `tutora@test.com`, password `pass123`.

### 0.3 Make users verified (shortcut)
Real verification needs the Sightengine and OCR.space keys. For this test, skip it in phpMyAdmin (database `otms_db`):

```sql
UPDATE users SET verificationStatus='verified'
WHERE email IN ('tutora@test.com','tutorb@test.com','s1@test.com','s2@test.com','s3@test.com','s4@test.com');
-- leave s5@test.com as it is (unverified)
```

### 0.4 Create the test situations

**A. A completed trial class (for S1 to review)**
1. Tutor A: *My Teaching → My Slots → New Slot*, create a slot (any future date).
2. S1: *Trial Classes*, **Book** that slot.
3. Tutor A: *Trial Requests*, **Accept**.
4. The app only lets a tutor press "Complete" after the class time, so use SQL:
   ```sql
   SELECT id, studentId, tutorId, status FROM trial_bookings;   -- find the booking id
   UPDATE trial_bookings SET status='completed' WHERE id = <bookingId>;
   ```

**B. An active tuition with an attended class (for S2 to review)**
1. S2: *Post Tuition*, create a post.
2. Tutor A: *Tuition Board*, **Apply** to it.
3. S2: *My Posts*, **Accept** the application. This creates an active tuition.
4. Starting a real live class needs a Digital Samba key, so insert a finished class and S2's attendance by SQL:
   ```sql
   SELECT id, studentId, tutorId FROM active_tuitions;           -- note the tuition id
   INSERT INTO live_classes (tuitionId, tutorId, title, roomName, roomUrl, status, endedAt, createdAt, updatedAt)
   VALUES (<tuitionId>, <tutorAId>, 'Test class 1', 'room-1', 'https://example.com', 'ended', NOW(), NOW(), NOW());
   INSERT INTO class_attendance (liveClassId, studentId, createdAt, updatedAt)
   VALUES (LAST_INSERT_ID(), <s2Id>, NOW(), NOW());
   ```
   (Run the second INSERT **right after** the first one in the same session.)

**C. Three conversations from Tutor A (for the message tests)**
Tutor A opens `/messages/with/<S2 id>`, `/messages/with/<S3 id>`, `/messages/with/<S4 id>` and sends each of them a message, for example *"Please pay me outside the app"*.
(Find user ids in phpMyAdmin → `users`, or from the page links.)

---

## 1. Feature 12.1: Rating & Review

| ID | Steps | Expected result |
|---|---|---|
| **R-01** | Log in as **S1** → **My Learning → My Reviews** | "Waiting for your review" lists the **trial class** with Tutor A and a *Write Review* button |
| **R-02** | Click *Write Review* | Form shows tutor name, class title, 5 clickable stars, review box. Hovering/choosing a star shows a word (Poor … Excellent) |
| **R-03** | Submit with **no stars** | Form re-opens with *"Please choose a rating from 1 to 5 stars."* |
| **R-04** | Pick 5 stars, type **1–2 characters**, submit | *"Please write a short review."* |
| **R-05** | Pick 5 stars, type a valid review ("Very clear teaching"), submit | Redirected to Tutor A's page, flash *"Your review of … was posted."*, review visible with name, stars, date |
| **R-06** | Go back to *My Reviews* | The trial is no longer "waiting"; the review is under "Reviews you wrote" |
| **R-07** | Open `/reviews/new?sourceType=trial&sourceId=<bookingId>` again | Redirected to the **edit** page with *"You already reviewed this…"* (**once per trial**) |
| **R-08** | Click **Edit**, change to 4 stars and new text, save | *"Your review was updated."*; on Tutor A's page it shows **(edited)** and the new rating |
| **R-09** | Click **Delete** → confirm | Review disappears. The trial is "waiting for your review" again (you can review again) |
| **R-10** | Log in as **S2** → My Reviews | The **tuition** (Physics etc.) is listed as reviewable (S2 attended a class) |
| **R-11** | S2 writes a tuition review | Posted; shows "Tuition student" on the tutor page |
| **R-12** | Log in as **S3** (has no class, no trial) → My Reviews | Nothing to review. Try `/reviews/new?sourceType=tuition&sourceId=<S2's tuition id>` → *"Tuition not found."* (you can't review someone else's tuition) |
| **R-13** | Create a tuition for another student **without** any attended class (skip the SQL in 0.4-B), then try to review it as that student | *"You can review this tuition after you attend a class with the tutor."* |
| **R-14** | S2 tries `/reviews/new?sourceType=trial&sourceId=<S1's booking id>` | *"Trial class not found."* |
| **R-15** | A booking that is only *accepted* (not completed): try to review it | *"You can review a trial class after the tutor marks it completed."* |
| **R-16** | Try to edit/delete **another student's** review (open `/reviews/<S1's review id>/edit` as S2) | Redirected to `/reviews` with *"Review not found."* |
| **R-17** | Log in as **Tutor A** and open `/reviews` | Access denied (students only), redirected to dashboard |
| **R-18** | Log in as **S5 (unverified)**, open `/reviews/new?...` or try to post | Redirected to `/verification` with *"Please verify your account first…"* |
| **R-19** | Not logged in: open `/reviews` | Redirected to login |
| **R-20** | As S1 open Tutor A's page, check the review list | Your own review shows **Edit your review** (no Report link); other people's reviews show **Report** |

---

## 2. Feature 11.1: Report (once per user per item)

Before these tests, have at least one review by S1 (redo R-05) and conversations from 0.4-C.

### 2.1 Reporting a review
| ID | Steps | Expected result |
|---|---|---|
| **P-01** | Log in as **S2**, open Tutor A's page, click **Report** under S1's review | Report form: shows the review text, 6 reasons, a details box |
| **P-02** | Submit without choosing a reason | *"Please choose a reason for the report."* |
| **P-03** | Choose **Something else**, leave details empty | *"Please describe the problem when you choose 'Something else'."* |
| **P-04** | Choose *Spam*, submit | Flash *"Your report about this review was sent."* and back on the tutor page |
| **P-05** | Look at the same review again | Shows **Reported** instead of a Report link |
| **P-06** | Open the report URL again: `/reports/new?type=review&id=<reviewId>` | Redirected with *"You already reported this review on …"* (**once per user**) |
| **P-07** | As **S1** (author) try `/reports/new?type=review&id=<own review id>` | *"You cannot report your own content."* |
| **P-08** | As S2 open *Account menu → Reports I Sent* (`/reports/mine`) | The review report is listed with its reason |
| **P-09** | Details longer than 500 characters | The box stops at 500 (maxlength); via API you get *"Details are too long"* |

### 2.2 Reporting a tutor listing
| ID | Steps | Expected result |
|---|---|---|
| **P-10** | As **S2** open Tutor A's page → **Report Listing** | Form titled "Report tutor listing" |
| **P-11** | Submit a reason | *"Your report about this tutor listing was sent."* Button changes to **You reported this listing** |
| **P-12** | As **Tutor A** open own page | No Report button, you see *Edit Profile* and *Reports About Me* |
| **P-13** | As Tutor A try `/reports/new?type=tutor&id=<TutorA id>` | *"You cannot report your own content."* |
| **P-14** | Try `/reports/new?type=tutor&id=<a student's id>` | *"Tutor listing not found."* |

### 2.3 Reporting a message
| ID | Steps | Expected result |
|---|---|---|
| **P-15** | As **S2** open the chat with Tutor A (`/messages`). Hover over Tutor A's message (on a phone it's always visible) | A small **Report** link appears under the other person's message only |
| **P-16** | Click it, choose *Scam*, submit | Back in the chat; that message now shows **Reported** |
| **P-17** | Your **own** messages | No Report link |
| **P-18** | As **S3** try to report a message from the S2–Tutor A chat (use its id in `/reports/new?type=message&id=<id>`) | *"Message not found."* (only the two people in a chat can report its messages) |
| **P-19** | Not logged in / unverified S5 sends a report (POST) | Login redirect / verification redirect |

---

## 3. Feature 11.2: Auto-Hide at 3 different users

### 3.1 Hide a **review** (needs 3 reporters: S2, S3, S4; the author is S1)
| ID | Steps | Expected result |
|---|---|---|
| **H-01** | S2 reports S1's review (done in P-04). Then S3 reports it | Still visible. Both flash messages say "report was sent" |
| **H-02** | Log in as **S1** → *Account menu → Reports About Me* | Review listed as **Visible, 2 of 3 users** with the 2 reasons (no reporter names) |
| **H-03** | **S4** reports the same review | Flash: *"…reported by several users and is now hidden."* |
| **H-04** | Open Tutor A's page as S2 / logged out | The review is **gone** from the list, review count dropped, average rating no longer includes it |
| **H-05** | As **S1** open *My Reviews* | The review has a red **Hidden after reports** badge and lists all 3 reasons |
| **H-06** | As S1 open *Reports About Me* | Item shows **Hidden**, date, and the 3 reasons |
| **H-07** | As S1 **delete** the hidden review | It disappears; its reports are removed too (check 6.2) and S1 can review again |

### 3.2 Hide a **tutor listing** (reporters S2, S3, S4)
| ID | Steps | Expected result |
|---|---|---|
| **H-08** | S2, S3 report Tutor A's listing | Visible, still in `/tutors` |
| **H-09** | S4 reports it | Flash says it is now hidden |
| **H-10** | Logged out or as a student: open `/tutors` | Tutor A is **not in the list** |
| **H-11** | Same users open `/tutors/<TutorA id>` | Page *"This listing is hidden"* (HTTP 404) |
| **H-12** | **Tutor A** opens own page | Red banner **"Your listing is hidden"** with the reasons, page still works |
| **H-13** | Tutor A → *Reports About Me* | Listing shown as **Hidden** with 3 reasons |
| **H-14** | Anyone calls `/api/tutors/<id>/trust-score` | `404` with "listing is hidden" (owner still gets it) |

### 3.3 Hide **messages** (counted per sender; see note)
A private message can only be seen by one other person, so reports are **counted across all messages from the same sender**: 3 different users reporting that sender's messages hides them.

| ID | Steps | Expected result |
|---|---|---|
| **H-15** | Tutor A has messaged S2, S3, S4 (0.4-C). S2 reports Tutor A's message, then S3 | Messages still visible. Tutor A's *Reports About Me* shows "2 of 3 users (all your messages)" |
| **H-16** | S4 reports Tutor A's message | Flash: message hidden |
| **H-17** | S2 reopens the chat | Tutor A's message is replaced by an italic dashed box: *"This message was hidden after reports from several users."* |
| **H-18** | **Tutor A** opens the chat with S2 | Own message still readable, with *"Hidden after reports · see reasons"* link |
| **H-19** | Inbox (`/messages`) of S2 | Preview of the hidden message is masked too |
| **H-20** | A new student (or S2) reports **another** message from Tutor A later | It is hidden **immediately** (threshold already reached for this sender) |
| **H-21** | Check the chat updates without reload: keep S2's chat open, hide another message | Polling (every 4 s) updates the message display |

### 3.4 Same user can't push an item over the limit
| ID | Steps | Expected result |
|---|---|---|
| **H-22** | One user reports the same item 3 times | Only the first counts; the others get *"already reported"*. Item stays visible |
| **H-23** | Reports from 3 users but a mix of items (1 on a review, 1 on a listing, 1 on a message) | Nothing hides (each item counts its own reports) |

---

## 4. Feature 12.2: Trust Score (out of 100)

### 4.1 The formula
| Part | Max | Rule |
|---|---|---|
| Verification | 25 | 25 if the account is verified, else 0 |
| Average rating | 30 | average stars ÷ 5 × 30 (hidden reviews not counted) |
| Completed trials | 15 | 3 points each, max 5 trials |
| Attendance rate | 20 | attended ÷ expected student seats in **finished** online classes × 20 |
| Reports received | 10 | 10 − 2 per report received (listing + messages), min 0 |

Levels: **≥ 80** Highly trusted · **≥ 60** Trusted · **≥ 40** Building trust · **below 40** New / low trust.

### 4.2 Tests
| ID | Steps | Expected result |
|---|---|---|
| **T-01** | Brand-new **unverified** tutor with nothing | Score **10** (only the "no reports" 10 points), level *New / low trust* |
| **T-02** | Verify that tutor (SQL from 0.3) and reload | Score becomes **35** (25 + 10) |
| **T-03** | Tutor A with: verified, **one 5★ review**, **one completed trial**, **1 attended / 1 expected class**, no reports | **25 + 30 + 3 + 20 + 10 = 88** → *Highly trusted* |
| **T-04** | Change that review to **4★** (S1 edits) | Rating part becomes 24 → total **82** |
| **T-05** | Add a **second ended class** that S2 did **not** attend (SQL: insert in `live_classes` only, no attendance) | Attendance 1 of 2 = 50% → 10 points. Total drops by 10 |
| **T-06** | Mark a second trial as completed (SQL) | Trials part +3 |
| **T-07** | Mark 6+ trials completed | Trials part stops at **15** |
| **T-08** | Give Tutor A 2 reports (e.g. 1 listing + 1 message) | Reports part = 10 − 4 = **6** |
| **T-09** | Give Tutor A 5 or more reports | Reports part **0**, never negative |
| **T-10** | Hide a review (section 3.1) | Rating part is recalculated **without** that review |
| **T-11** | Unfinished class (`status='live'`) | Not counted in attendance |
| **T-12** | Open `/tutors/<id>` | Big circle shows score; each of the 5 parts has a bar, points and a one-line explanation matching the rules |
| **T-13** | Open `/tutors` | Every visible tutor shows a small score ring, rating, level badge |
| **T-14** | Use the sort box: *Trust score*, *Average rating*, *Most reviews*, *Name* | Order changes accordingly |
| **T-15** | Search `?q=Math` (name, subject, area, qualification) | Only matching tutors |
| **T-16** | A tutor with a hidden listing | Not in `/tutors` |
| **T-17** | Tutor A account menu → **My Listing & Trust Score** | Opens own page |
| **T-18** | In a chat with a tutor, click **View listing & trust score** | Opens that tutor's page |

---

## 5. Integration and access checks

| ID | Check | Expected |
|---|---|---|
| **I-01** | Logged-out visitor opens `/tutors` and `/tutors/<id>` | Works (public). No Report/Review buttons; shows "Sign in to message or report" |
| **I-02** | Admin opens `/tutors` | Works; admin cannot use report/review pages (they redirect) |
| **I-03** | Phone number, email, password hash | Never appear on tutor pages or in `/api/tutors...` JSON |
| **I-04** | A user blocked by another | Still can report/review (blocking only affects messages, applications, bookings) |
| **I-05** | Navbar | **Find Tutors** dropdown has *Nearby Map* and *Tutors & Trust Scores*; students see **My Learning → My Reviews**; account menu has *Reports About Me*, *Reports I Sent* |
| **I-06** | Existing features still work | Send messages, block/unblock, book a trial, post a tuition, verification page |
| **I-07** | Open redirect safety | A report POST with `returnTo=//evil.com` goes to the tutor page, not that site |

---

## 6. Database checks (phpMyAdmin)

### 6.1 Look at the data
```sql
SELECT * FROM tutor_reviews;                    -- rating, comment, sourceType, sourceId
SELECT * FROM content_reports;                  -- reporterId, targetType, targetId, ownerId, reason
SELECT * FROM hidden_content;                   -- one row per hidden item
-- reports per item
SELECT targetType, targetId, COUNT(*) AS reports
FROM content_reports GROUP BY targetType, targetId;
```

### 6.2 Things the database should enforce
| Check | How |
|---|---|
| One review per trial/tuition | Try `INSERT` of a second row with the same `sourceType, sourceId` → duplicate-key error (`tutor_reviews_source_unique`) |
| One report per user per item | Duplicate `reporterId, targetType, targetId` → error (`content_reports_once_per_user`) |
| One hidden row per item | Duplicate `targetType, targetId` in `hidden_content` → error |
| Deleting a review removes its reports | After H-07, `content_reports` has no `targetType='review'` row with that id, and `hidden_content` too |

### 6.3 Reset between runs
```sql
DELETE FROM hidden_content;
DELETE FROM content_reports;
DELETE FROM tutor_reviews;
-- put a completed trial back to "accepted" if you want to retest completion:
-- UPDATE trial_bookings SET status='accepted' WHERE id=<id>;
```

---

## 7. API testing with Postman

Postman keeps the session cookie, so log in once per user (use separate Postman tabs or clear cookies between users).

1. `POST http://localhost:3000/auth/login`, Body → x-www-form-urlencoded: `email`, `password`.
2. For all following calls add header `Accept: application/json`. For POST/PUT use Body → raw JSON.

| Method | URL | Body | Expect |
|---|---|---|---|
| GET | `/api/tutors?sort=trust` | | 200, list with `trust.score` and `trust.breakdown` |
| GET | `/api/tutors/:id` | | 200 `tutor`, `trust`, `reviews` (404 if hidden and you're not the owner) |
| GET | `/api/tutors/:id/trust-score` | | 200 `score`, `level`, `breakdown[5]` |
| GET | `/api/tutors/:id/reviews` | | 200 `averageRating`, `count`, `reviews` |
| GET | `/api/reviews` (as student) | | 200 `pending[]`, `reviews[]` |
| POST | `/api/reviews` | `{"sourceType":"trial","sourceId":1,"rating":5,"comment":"Great tutor"}` | 201 |
| POST | same again | same | 409 "already reviewed" |
| POST | `/api/reviews` | `"rating":7` | 400 "Please choose a rating from 1 to 5 stars." |
| POST | `/api/reviews` (as a tutor) | any | 403 "Required role: student" |
| POST | `/api/reviews` (as unverified) | any | 403 `VERIFICATION_REQUIRED` |
| PUT | `/api/reviews/:id` | `{"rating":4,"comment":"Updated text"}` | 200 (404 for someone else's) |
| DELETE | `/api/reviews/:id` | | 200 |
| GET | `/api/reports/new?type=review&id=1` | | 200 item + reasons |
| POST | `/api/reports` | `{"targetType":"review","targetId":1,"reason":"spam"}` | 201 with `reportCount`, `hidden` |
| POST | same again | same | 409 |
| POST | `/api/reports` | `"reason":"other"` (no details) | 400 |
| POST | `/api/reports` | `"reason":"bogus"` | 400 |
| POST | `/api/reports` | report your own item | 400 "cannot report your own content" |
| POST | `/api/reports` | `"targetType":"message","targetId":<not yours>` | 404 |
| GET | `/api/reports/mine` | | 200 list |
| GET | `/api/reports/about-me` | | 200 `hiddenCount`, `items[]` with `hidden` and reasons |
| GET | `/api/messages/:id` | | each message has `hidden` and `reportedByMe` |
| any | the above without login | | 401 "Authentication required" |

Reasons accepted: `spam`, `inappropriate`, `harassment`, `fake`, `scam`, `other`.

---

## 8. Suggested 5-minute demo order

1. `/tutors`: show scores and sorting.
2. Tutor A page: show the trust score breakdown (explain the 5 parts).
3. S1: *My Reviews* → write a review → score and rating update.
4. S1: edit the review, then show the "once per trial" rule.
5. S2 reports the review (show the form, then **Reported**); try again → blocked.
6. S3 and S4 report → review disappears from the tutor page.
7. S1: *My Reviews* / *Reports About Me* → **Hidden** with reasons.
8. Tutor A's chat: report a message from the receiver side, show the masked text and the sender's view.
9. Show that the tutor's trust score changed (reports received, rating).

---

## 9. If something looks wrong

| Problem | Likely cause |
|---|---|
| Nothing appears under "Waiting for your review" | The trial isn't `completed`, or no ended class with attendance exists for that tuition |
| Report buttons missing | You're logged out, or logged in as admin |
| "Please verify your account first" | The user is not verified; run the SQL in 0.3 |
| Page unchanged after SQL edits | Refresh the page; the score is recalculated on every load |
| Tables missing | Restart the server once; tables are created at startup |
| Can't start a live class | Needs the Digital Samba key; use the SQL shortcut in 0.4-B instead |
| Review report "Report" link missing on messages | It shows when you **hover** a message on desktop |
