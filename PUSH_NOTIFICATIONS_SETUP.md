# Student session and push notification setup

## What is included
- Student sign-in is restored automatically while Firebase Auth still has a valid saved session.
- Attendance, in-app notifications, and leave-application status are watched live through Firestore listeners.
- A student can opt in to browser push notifications from the Student Portal.
- Firebase Cloud Functions send push messages for new attendance notifications and leave-application status changes.

## One-time Firebase setup still required for background push
1. Open Firebase Console → Project settings → Cloud Messaging.
2. Under Web Push certificates, generate a key pair and copy the public key.
3. In `firebase-cloud.js`, replace `PASTE_FIREBASE_WEB_PUSH_CERTIFICATE_KEY_HERE` with that public key. Commit the change.
4. Open Firebase Console → Firestore Database → Rules. Paste the repository's updated `firestore.rules` contents and click Publish.
5. Cloud Functions require the Firebase project to be on the Blaze (pay-as-you-go) plan with billing enabled. Review the expected Google Cloud costs before enabling billing.
6. Install Firebase CLI on a computer or use Google Cloud Shell, authenticate, select project `maharaja-sayajirao-university`, then run:
   ```bash
   firebase use maharaja-sayajirao-university
   firebase deploy --only functions
   ```
7. Open the Student Portal in Chrome, sign in, and tap **Enable phone notifications**. Allow notifications when Chrome asks.

## Important
- Push messages cannot be sent until the VAPID key is added and the Cloud Functions are deployed.
- The browser must support Web Push and the student must grant notification permission.
- On Android, Chrome may need to be allowed to show notifications in Android app settings.
- Session restoration is on the same browser/device where the student previously signed in. Clearing site data, signing out, or using a different browser/device requires signing in again.
- This repository setup does not configure push notifications on behalf of Firebase Console; the console steps above are required.
