# SmartClass Attendance Management System

This repository contains the SmartClass teacher attendance portal and student portal.

## Files
- `index.html` — Teacher / main attendance portal
- `student.html` — Student portal

## Run locally
Open `index.html` in a modern browser. Camera access generally requires HTTPS or localhost.

## Publish with GitHub Pages
1. Open **Settings → Pages**.
2. Under **Build and deployment**, select **Deploy from a branch**.
3. Choose branch **main** and folder **/(root)**, then save.
4. After deployment, open:
   - Main portal: `https://Deepak025y.github.io/smartclass-attendance-for-MSU/`
   - Student portal: `https://Deepak025y.github.io/smartclass-attendance-for-MSU/student.html`

## Important
This static GitHub Pages deployment does not provide a secure shared database or server-side authentication. Browser-local storage does not synchronize between devices. Connect and configure Firebase Authentication, Firestore, Storage, and restrictive Security Rules before using real student records or biometric images. Do not publish real student data, face images, API secrets, or private credentials in this public repository.
