# Firebase setup — Maharaja Sayajirao University

Project ID: `maharaja-sayajirao-university`

## Code now connected

- Teacher accounts use Firebase Authentication email/password.
- Teacher records, classes, face descriptors, sessions and attendance are stored in private Firestore subcollections.
- Students sign in with **Class name + Roll number + password**. Student passwords are held by Firebase Authentication, not Firestore.
- Students see class names, class sizes and aggregate session analytics. Individual attendance is stored in private per-student records, not exposed to other students.
- Student leave applications are private to the student and the owning teacher.
- Attendance notifications are written to a private per-student subcollection.
- The standalone student portal includes a directory of active classes and class-level attendance summaries.

## One-time Firebase Console steps

The application code is committed to GitHub. Firestore and Storage rules must be deployed before the enrollment workflow can safely accept real student data.

1. Open [Firestore Rules](https://console.firebase.google.com/project/maharaja-sayajirao-university/firestore/rules).
2. Open the repository file [firestore.rules](https://github.com/Deepak025y/smartclass-attendance-for-MSU/blob/main/firestore.rules), copy its complete contents, paste them into the Rules editor, and click **Publish**.
3. Open [Authentication settings](https://console.firebase.google.com/project/maharaja-sayajirao-university/authentication/settings). Under **Authorized domains**, add `deepak025y.github.io` if it is not already listed. Then open [Authentication → Users](https://console.firebase.google.com/project/maharaja-sayajirao-university/authentication/users).
4. Open the teacher portal and choose **Create teacher account**. Use the teacher's university email and a strong password. The portal displays the new Firebase Auth UID.
5. In Firestore **Data**, create collection `teacherProfiles`. Create a document whose document ID is exactly that UID. Add these fields:
   - `role` — string — `teacher`
   - `active` — boolean — `true`
6. Return to the teacher portal and sign in with that email/password. The dashboard should load from Firestore.

If the teacher account already exists in Authentication, use its UID from Authentication → Users instead of creating a duplicate account.

## Student accounts

Register students from the teacher portal after the teacher account is activated. Enter the class, name, roll number, password and face reference photos. The portal creates the student's Firebase Authentication account and mapping. Students sign in using the exact class name used during registration, their roll number and the password set by the teacher.

Roll numbers can repeat in different classes. Use distinct class names for distinct classes because the internal student sign-in alias is derived from the class name and roll number. Keep class names stable after students are registered.

## Data and migration notes

- Existing localStorage accounts and attendance are not automatically imported into Firebase. Keep the old browser data until a separate migration has been planned and verified.
- Student face descriptors remain in the teacher-only Firestore workspace. Only name, roll number, class information and attendance records are published to signed-in student views.
- The student portal can show active classes and class-level attendance analytics. Student notifications are private to the matching student account.
- In-app Present notifications update live while the student portal is open. Background phone push notifications require the Firebase Cloud Function to be deployed and the student to enable notifications on that device.
- Do not change the security rules to broad authenticated-user read/write access. Do not put passwords, face descriptors, or private leave reasons in public class documents.
- The Firebase web config in `firebase-config.js` is public client configuration. Never put a service-account private key in this repository.

## Publish enrollment, student sync and push-notification rules

The repository now includes the Firestore rules path in `firebase.json`. After pulling the latest `main` branch, deploy the updated rules and notification functions from the repository root:

```bash
firebase deploy --only firestore:rules,storage,functions --project maharaja-sayajirao-university
```

Cloud Functions deployment may require the Firebase project to use the Blaze billing plan. Students must sign in to the student portal, select **Enable phone notifications**, and allow browser notifications on each device. In-app notifications and live attendance updates work while the student portal is open once the new Firestore rules are published.


## Student self-enrollment and teacher approval

- Students can browse active classes or enter the class ID / enrollment code on the student portal.
- A student creates a portal credential, submits name, roll number, contact email and one reference photo. The request remains pending until the owning teacher reviews it.
- Enrollment photos are uploaded to the private Firebase Storage path `enrollmentPhotos/{studentUid}/{requestId}`; the teacher can read the image for review. Storage rules limit uploads to JPG, PNG or WEBP under 5 MB.
- The teacher's **Enrollment requests** tab receives live Firestore updates. Approval processes the submitted photo through the existing browser face detector, creates the private teacher roster entry and student account mapping, and sends an in-app student notification. Rejection sends a rejection notification.
- Class enrollment codes are shown in the teacher's class list and published with the public class directory. Existing classes receive a code the next time their teacher opens the dashboard and saves the cloud data.
- Deploy both Firestore and Storage rules before using the feature: `firebase deploy --only firestore:rules,storage --project maharaja-sayajirao-university`.
- GitHub Pages only hosts the static front end. This repository change does not itself deploy Firebase rules or Cloud Functions. Confirm Firebase Authentication, Firestore and Storage are enabled for the project before inviting students.
