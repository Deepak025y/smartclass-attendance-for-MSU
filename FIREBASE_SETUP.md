# Firebase setup — Maharaja Sayajirao University

Project ID: `maharaja-sayajirao-university`

## Current state
- Firebase Authentication Email/Password provider is enabled.
- Cloud Firestore Standard database exists.
- The current Firestore rules deny all access.
- `firebase-config.js` contains the web app config (safe to include in browser code).
- `firestore.rules` is a restrictive starting ruleset. It does not make the existing localStorage app cloud-enabled by itself.

## Required one-time Firebase Console steps

1. Open https://console.firebase.google.com/project/maharaja-sayajirao-university/firestore/rules
2. Replace the current rules with the contents of `firestore.rules`, then click **Publish**.
3. In Firestore **Data**, create a collection named `teacherProfiles`.
4. Create a document whose document ID is the Firebase Auth UID of the teacher account that should administer this app. The document can contain:
   `{ "role": "teacher", "active": true }`
   The UID is available in Authentication → Users after the teacher account signs in once. Do not use an email address as the document ID.
5. Keep all other collections empty; the application should create data documents after the cloud code is connected.

## Student credentials model
The intended student sign-in is **Class + Roll number + password**. Firebase Auth email/password accounts can support this without asking students for email by assigning each student a deterministic internal sign-in alias. The alias must be generated from a normalized class ID and roll number, while the password is held only by Firebase Authentication—not in Firestore or localStorage. Duplicate roll numbers in different classes are therefore distinct.

## Important
Do not publish permissive rules such as `allow read, write: if request.auth != null`. Do not store face descriptors, student passwords, or private leave reasons in public class documents. Face descriptors must remain teacher-only. This repository currently has a localStorage-based application; publishing these rules alone does not migrate existing data or enable cross-device sync. The application code still needs its Firebase Auth/Firestore integration and a one-time import of any local records.
