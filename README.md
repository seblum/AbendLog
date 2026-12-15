# AbendLog

A private evening habit journal for seblum. Each calendar date has one editable check-in for sleep, water, coffee, sport, meat and alcohol. Trends show 7, 30, 90 or 365 days ending on the date you choose. Missing dates appear as gaps.

## Run locally

Double-click `start.command` on macOS, or run the following command from this checkout with Python 3.9 or newer and SQLite support.

```sh
python3 server.py
```

Open the site and choose a password for the local `seblum` account. Returning visits use the same password. [Local journal](http://127.0.0.1:8741/)

The server listens on loopback. Personal entries, password hashes and sessions live in `.abendlog/journal.sqlite3`, excluded from Git. Stop the server before copying this file for a backup. Run `python3 server.py --reset-password` to change the local password and revoke existing sessions. Use `--port` and `--database` for a separate local instance.

Sleep is stored in minutes. Water is stored as a range. Pick the highest threshold you passed. Exactly 2 L belongs in the **>1 L** range. Coffee is a number of cups from 0 to 30. Entries from before coffee tracking have no value until you edit them. Sport, meat and alcohol each take an explicit yes or no. Saving an existing date updates it, and simultaneous edits raise a conflict so you can reload the latest version.

## Service and infrastructure

This repository owns the website in `web/`, the local preview server and the Android app. The API source, its Lambda bundle and the AWS infrastructure live in `iac-aws-cloud/stacks/abendlog-backend`.

The local server validates entries with `model.py`, a copy of the API's contract. Apply validation changes to both copies.

The IaC stack provisions a Cognito user pool, a JWT-authorized HTTP API, Lambda, a DynamoDB table, a private S3 bucket and CloudFront. Each DynamoDB entry uses the signed-in user's Cognito subject and the ISO calendar date as its key. The cloud website signs in on its own page by calling Cognito directly, like MuschelMoments. The local SQLite database and the cloud table have independent account and data lifecycles.

### Publishing the website

After reviewing and deploying the stack, create `seblum` as an admin-invited Cognito user with your email. The sign-in page asks for a new password the first time.

Terraform writes the public `config.json` used by the cloud website. GitHub Actions tests every push. Pushes to main and manual runs then deploy `web/` when these repository variables are set from the stack's Terraform outputs.

| Variable | Terraform output |
| --- | --- |
| `AWS_DEPLOY_ROLE` | `deploy_role_arn` |
| `FRONTEND_BUCKET` | `frontend_bucket` |
| `DISTRIBUTION_ID` | `distribution_id` |
| `FRONTEND_URL` | `frontend_url` |

Authentication uses GitHub OIDC, restricted to this repository's main branch. No AWS access keys are stored. `scripts/deploy.sh` uploads assets before HTML, waits for the cache invalidation and verifies the live commit through `/release.json`.

## Android and Obtainium

The app shows the AbendLog website in its own window and stays signed in for up to 30 days. Links to other sites open in your browser. The package ID for releases is `me.seblum.abendlog`. The debug build has a separate package ID.

For a local debug build, use JDK 17 and set `ANDROID_HOME` to an Android SDK containing `platforms;android-35` and `build-tools;35.0.0`.

```sh
python3 android/build.py
adb reverse tcp:8741 tcp:8741
adb install -r android/build/AbendLog-debug.apk
```

The debug app opens the local preview through the USB connection. Set `--site-url` to test an HTTPS deployment.

To publish APK updates, set the GitHub repository variable `ABENDLOG_SITE_URL` to the live HTTPS website. Keep one release signing key for future updates and configure these Actions secrets.

Create the key once and store its values. Keep the keystore file and its password in a safe place, because Android only installs updates signed with the same key.

```sh
keytool -genkeypair -keystore abendlog-release.jks -alias abendlog -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=AbendLog"
base64 < abendlog-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 -R seblum/AbendLog
gh secret set ANDROID_KEY_ALIAS -R seblum/AbendLog --body abendlog
gh secret set ANDROID_STORE_PASSWORD -R seblum/AbendLog
gh secret set ANDROID_KEY_PASSWORD -R seblum/AbendLog
```

The last two commands ask for the value. Enter the keystore password both times.

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded release keystore |
| `ANDROID_KEY_ALIAS` | Signing key alias |
| `ANDROID_STORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_PASSWORD` | Signing key password |

A release tag such as `v0.1.0` builds and verifies the signed APK and attaches it to the GitHub Release. Each higher semantic version produces a higher Android version code. Once the first release is published, enter the AbendLog GitHub repository URL in Obtainium's **Add App** screen. For a private repository, configure a GitHub token in Obtainium with read access to that repository. [Obtainium](https://github.com/ImranR98/Obtainium) · [Android APK signing](https://developer.android.com/tools/apksigner)

## Checks

```sh
python3 -m unittest discover -s tests -v
```

The local HTTP tests use a temporary database. The Lambda tests run in `iac-aws-cloud`.

Run `npm test` with Node.js 22 or newer to exercise the cloud sign-in, first password, password reset, token refresh and logout against a simulated Cognito endpoint.

<details>
<summary>Journal artwork</summary>

The built-in image generator produced the [blue-hour landscape](web/assets/blue-hour.webp) with this prompt.

> A wide, cinematic blue-hour photograph of a silent alpine lake. Layered ink-blue mountain ridgelines recede into mist; the tallest crags are on the right, with an open expanse of luminous periwinkle sky on the left. A small pale moon above the mountains and a soft reflection on the rippled water. Fine film grain, natural light, restrained indigo and cobalt palette. Compose for a personal evening journal header, with the landscape still recognizable in a shallow horizontal crop. No lettering, buildings, people or logos.

</details>
