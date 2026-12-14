# the android app (story 106)

tinerary on Google Play is a Trusted Web Activity: a small Android app,
`com.tinerary.app`, that opens https://www.tinerary.com full screen in Chrome
with no browser bar. Everything people see is the website. A site deploy
updates the app; a new .aab is only needed when something in `android/`
changes.

## what lives where

| thing | where |
| --- | --- |
| app settings (name, colours, host, version) | `android/twa-manifest.json` |
| the android project | `android/` (written by `scripts/android/generate-twa.mjs`) |
| icons | `scripts/android/make-icons.mjs` draws them into `public/icons/` |
| link file android checks | `/.well-known/assetlinks.json`, from `lib/android-app.ts` |
| build | GitHub Actions, "Android app" workflow, makes the .aab |
| offline page | `/offline`, shown by `public/sw.js` |
| account deletion page for Play | `/delete-account` |

## the upload key: never in git

Play App Signing means Google holds the key that signs what people install.
You only hold the **upload key**, which proves an upload came from you. If it
is lost, Play support can reset it, so losing it is a delay, not a disaster.
Leaking it is worse: someone could upload as you.

Where it is kept:

1. **The file and both passwords: your password manager** (as an attachment
   plus two password fields), with one offline copy (a USB stick in a drawer).
2. **GitHub repo secrets**, so the workflow can sign. Nowhere else.

`.gitignore` refuses `*.keystore`, `*.jks`, `*.aab` and `*.apk`.

Make it once, on your own computer (needs Java's `keytool`):

```sh
keytool -genkeypair -v -keystore upload-key.keystore -alias upload \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=tinerary, O=Tinerary LLC, C=US"
```

Then add four secrets in GitHub (repo settings, secrets and variables, actions):

| secret | value |
| --- | --- |
| `ANDROID_UPLOAD_KEYSTORE_BASE64` | output of `base64 -i upload-key.keystore` (mac) or `base64 -w0 upload-key.keystore` (linux) |
| `ANDROID_UPLOAD_KEYSTORE_PASSWORD` | the keystore password you typed |
| `ANDROID_UPLOAD_KEY_ALIAS` | `upload` |
| `ANDROID_UPLOAD_KEY_PASSWORD` | the key password (same as the keystore one if you pressed enter) |

## getting an .aab

GitHub, Actions, "Android app", "Run workflow". When it finishes, download the
artifact `tinerary-<version>-<code>-signed`. Unzip it: `app-release.aab` is
the file to upload. The run summary prints the upload key's SHA-256.

For every new upload, raise `appVersionCode` (and usually `appVersion`) in
`android/twa-manifest.json`, then regenerate:

```sh
npm i --no-save @bubblewrap/core@1.28.1
node scripts/android/make-icons.mjs
node scripts/android/generate-twa.mjs
```

## making links open in the app

Android opens tinerary links in the app only when
`https://www.tinerary.com/.well-known/assetlinks.json` lists the SHA-256 of
the key that signed the installed app. Two keys matter:

1. **upload key**: from the workflow summary. Lets an .aab you sideload
   for testing verify.
2. **Play's app signing key**: Play Console, your app, test and release,
   app integrity, app signing. It exists after the first upload.

Put both in `ANDROID_CERT_FINGERPRINTS` in `lib/android-app.ts` (or the
`ANDROID_CERT_SHA256` env var in Vercel, comma separated) and deploy. Until
Play's key is there, the installed app shows a browser bar and links open in
Chrome.

Only `www.tinerary.com` links open the app. `tinerary.com` (no www) redirects
in Vercel, and Android won't follow a redirect when it checks the file.

## Play listing checklist (Sid)

- Developer account: $25, ID check. A personal account made after
  13 Nov 2023 needs a closed test with 12 testers for 14 days in a row before
  it can publish. An organisation account (Tinerary LLC, needs a D-U-N-S
  number) skips that.
- Target API 36: already set.
- Privacy policy URL: https://www.tinerary.com/privacy
- Account deletion URL: https://www.tinerary.com/delete-account
- Store assets from story 106: 512px icon, 1024x500 feature graphic, phone
  screenshots.
