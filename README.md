# AbendLog

A private evening habit journal for seblum. Each calendar date has one editable check-in for sleep, water, sport, meat and alcohol. Trends show 7, 30, 90 or 365 days ending on the date you choose. Missing dates appear as gaps.

## Run locally

Double-click `start.command` on macOS, or run the following command from this checkout with Python 3.9 or newer and SQLite support.

```sh
python3 server.py
```

Open the site and choose a password for the local `seblum` account. Returning visits use the same password. The sample journal uses generated entries in browser memory and resets when you reload. [Local journal](http://127.0.0.1:8741/) · [Sample journal](http://127.0.0.1:8741/?sample=1)

The server listens on loopback. Personal entries, password hashes and sessions live in `.abendlog/journal.sqlite3`, excluded from Git. Stop the server before copying this file for a backup. Run `python3 server.py --reset-password` to change the local password and revoke existing sessions. Use `--port` and `--database` for a separate local instance.

Sleep is stored in minutes. Water is stored as a range. Pick the highest threshold you passed. Exactly 2 L belongs in the **>1 L** range. Sport, meat and alcohol each take an explicit yes or no. Saving an existing date updates it, and simultaneous edits raise a conflict so you can reload the latest version.

## Service and infrastructure

This repository owns the website in `web/`, the Lambda handler in `api/`, and the deployable [API ZIP](api/dist/abendlog-api.zip). Rebuild it after changing the handler or shared validation.

```sh
python3 scripts/bundle_api.py
git hash-object api/dist/abendlog-api.zip
```

Commit the ZIP with its source. Use its Git blob ID and SHA-256 digest in `iac-aws-cloud/stacks/abendlog-backend/artifact.json`. IaC reads the pinned artifact from this repository. For a local Terraform plan with the repos in different parent directories, set this environment variable from the AbendLog checkout.

```sh
export TF_VAR_abendlog_api_bundle="$PWD/api/dist/abendlog-api.zip"
```

The IaC stack provisions a Cognito user pool, a JWT-authorized HTTP API, Lambda, a DynamoDB table, a private S3 bucket and CloudFront. Each DynamoDB entry uses the signed-in user's Cognito subject and the ISO calendar date as its key. The cloud website uses the authorization-code flow with PKCE. The local SQLite database and the cloud table have independent account and data lifecycles. [Cognito authorization code flow](https://docs.aws.amazon.com/cognito/latest/developerguide/authorization-endpoint.html)

### Publishing the website

Once the service repository is on GitHub, the IaC repo can fetch its pinned Git blob. For a private service repository, set the IaC repository secret `ABENDLOG_CONTENTS_TOKEN` to a token with read-only Contents access to AbendLog. After reviewing and deploying the stack, create `seblum` as an admin-invited Cognito user with your email. The hosted sign-in page handles the initial password change.

Terraform writes the public `config.json` used by the cloud website. From the service checkout, publish the static files to the stack's bucket using an AWS profile with access to that deployment.

```sh
stack=/path/to/iac-aws-cloud/stacks/abendlog-backend
bucket=$(terraform -chdir="$stack" output -raw frontend_bucket)
distribution=$(terraform -chdir="$stack" output -raw distribution_id)
aws s3 sync web/ "s3://$bucket/" --exclude config.json --cache-control 'public,max-age=300'
aws cloudfront create-invalidation --distribution-id "$distribution" --paths '/*'
terraform -chdir="$stack" output -raw frontend_url
```

## Android and Obtainium

The home-screen app opens AbendLog in your default browser, using that browser's login session. The package ID for releases is `me.seblum.abendlog`. The debug build has a separate package ID.

For a local debug build, use JDK 17 and set `ANDROID_HOME` to an Android SDK containing `platforms;android-35` and `build-tools;35.0.0`.

```sh
python3 android/build.py
adb reverse tcp:8741 tcp:8741
adb install -r android/build/AbendLog-debug.apk
```

The debug launcher opens the local preview through the USB connection. Set `--site-url` to test an HTTPS deployment.

To publish APK updates, set the GitHub repository variable `ABENDLOG_SITE_URL` to the live HTTPS website. Keep one release signing key for future updates and configure these Actions secrets.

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

The local HTTP tests use a temporary database. Install `boto3` in your development environment to include the Lambda contract suite. Those tests mock DynamoDB. CI also rebuilds the service-owned ZIP and checks it against the committed file.

Run `npm test` with Node.js 22 or newer to exercise the cloud sign-in, token refresh and logout against a simulated Cognito endpoint.

<details>
<summary>Journal artwork</summary>

The built-in image generator produced the [blue-hour landscape](web/assets/blue-hour.webp) with this prompt.

> A wide, cinematic blue-hour photograph of a silent alpine lake. Layered ink-blue mountain ridgelines recede into mist; the tallest crags are on the right, with an open expanse of luminous periwinkle sky on the left. A small pale moon above the mountains and a soft reflection on the rippled water. Fine film grain, natural light, restrained indigo and cobalt palette. Compose for a personal evening journal header, with the landscape still recognizable in a shallow horizontal crop. No lettering, buildings, people or logos.

</details>
