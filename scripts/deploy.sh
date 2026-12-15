#!/usr/bin/env bash
set -euo pipefail
: "${FRONTEND_BUCKET:?Set FRONTEND_BUCKET from Terraform output}"
: "${DISTRIBUTION_ID:?Set DISTRIBUTION_ID from Terraform output}"
: "${FRONTEND_URL:?Set FRONTEND_URL from Terraform output}"
: "${GITHUB_SHA:?Set the release commit}"
deployment_account=$(aws sts get-caller-identity --query Account --output text)
if [[ "$deployment_account" != "855372857567" ]]; then
  printf 'Unexpected AWS deployment account: %s\n' "$deployment_account" >&2
  exit 1
fi
test -f dist/index.html
test -f dist/release.json

# Publish assets before HTML. Terraform owns config.json, so leave it alone.
aws s3 sync dist/ "s3://${FRONTEND_BUCKET}/" \
  --exclude 'config.json' --exclude 'index.html' --exclude 'release.json' \
  --cache-control 'no-cache,max-age=0,must-revalidate' --only-show-errors
aws s3 cp dist/index.html "s3://${FRONTEND_BUCKET}/index.html" \
  --content-type 'text/html; charset=utf-8' \
  --cache-control 'no-cache,max-age=0,must-revalidate' --only-show-errors
aws s3 cp dist/release.json "s3://${FRONTEND_BUCKET}/release.json" \
  --content-type 'application/json' --cache-control 'no-cache,max-age=0,must-revalidate' --only-show-errors
# The SPA rewrites extensionless paths; invalidate all cached HTML aliases too.
invalidation_id=$(aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" \
  --paths '/*' --query 'Invalidation.Id' --output text)
aws cloudfront wait invalidation-completed --distribution-id "$DISTRIBUTION_ID" --id "$invalidation_id"
curl --fail --silent --show-error --retry 5 --retry-all-errors "$FRONTEND_URL/" -o /tmp/abendlog-index.html
curl --fail --silent --show-error --retry 5 --retry-all-errors "$FRONTEND_URL/release.json" -o /tmp/abendlog-release.json
python3 - <<'PY'
import json, os
from pathlib import Path
assert json.loads(Path('/tmp/abendlog-release.json').read_text())['commit'] == os.environ['GITHUB_SHA'], 'Deployed commit does not match the release'
assert 'AbendLog' in Path('/tmp/abendlog-index.html').read_text(), 'Unexpected frontend HTML'
print('Verified deployed HTML and release commit.')
PY
