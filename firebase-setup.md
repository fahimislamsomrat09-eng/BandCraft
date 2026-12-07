# Firebase and Gemini setup

BandCraft uses Firebase Authentication for Google sign-in and a callable Cloud Function to call Gemini on Vertex AI. The browser never receives a Gemini API key or a service-account credential. Until you complete this setup, the site keeps local profiles and shows the setup-required message.

## 1. Create and configure a Firebase project

1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/). Link a Google Cloud billing account; Cloud Functions and Vertex AI usage may incur charges.
2. In **Build → Authentication → Sign-in method**, enable **Google** and choose a support email.
3. In **Authentication → Settings → Authorized domains**, add the domain where BandCraft will be hosted. Add `localhost` only for local development.
4. In **Project settings → General**, register a Web app and copy its Firebase web configuration. This client configuration is public and is not a Gemini key.
5. In **Build → Firestore Database**, create the default database in `us-central1`. BandCraft's daily quota is stored server-side; the included rules deny all browser access.
6. In Google Cloud Console, enable the **Vertex AI API** for the same project. Confirm that `gemini-2.5-flash` is available in `us-central1`.

## 2. Configure the website

In `index.html`, replace `window.BC_FIREBASE_CONFIG = null;` with the Web app configuration from step 4, for example:

```js
window.BC_FIREBASE_CONFIG = {
  apiKey: 'YOUR_FIREBASE_WEB_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  appId: 'YOUR_FIREBASE_APP_ID'
};
```

The Firebase Web API key identifies the Firebase project; it is not a Gemini credential. Never put a service-account JSON file or private key in `index.html`.

## 3. Install tools, grant Vertex access, and deploy

Install Node.js 22 and the Firebase CLI, then run these commands from the project directory in PowerShell:

```powershell
npm install -g firebase-tools
firebase login
firebase use --add
Set-Location .\functions
npm install
Set-Location ..
```

Choose the Firebase project when prompted by `firebase use --add`. Grant the Cloud Functions runtime service account the **Vertex AI User** and **Cloud Datastore User** roles in Google Cloud IAM so it can call Vertex AI and update the daily quota. The service-account address is shown under **Google Cloud → IAM** or in the Cloud Functions runtime settings; do not download or commit a service-account key.

Deploy the Firestore rules, callable function, and static site:

```powershell
firebase deploy --only firestore:rules,functions,hosting
```

The function uses Google Cloud Application Default Credentials through its runtime identity. There is no Gemini key to create, copy, or deploy.

## Quota and privacy

The callable function requires a Firebase-authenticated Google account, validates message size and tutor mode, and limits each account to 10 requests per UTC day. Daily counters contain only the Firebase user ID, date, and count; chat messages are sent to Vertex AI but are not written to Firestore. The function stores an `expiresAt` field on each counter. Enable Firestore TTL for the `geminiDailyQuotas` collection on the `expiresAt` field to automatically remove old counters.

Google sign-in does not sync BandCraft study progress. Existing profiles and study data remain in the current browser.
