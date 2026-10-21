#!/usr/bin/env bash
set -euo pipefail
umask 077

# No shell inputs. Secrets are injected as existing environment values, never code.
[[ "${EC2_HOST:-}" =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ ]] || { echo '::error::Existing SSH host configuration is unavailable'; exit 2; }
[[ "${EC2_USER:-}" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo '::error::Existing SSH user configuration is unavailable'; exit 2; }
preflight_dir=$(mktemp -d)
trap 'rm -rf "$preflight_dir"' EXIT
ssh-keyscan -T 10 -H "$EC2_HOST" > "$preflight_dir/known_hosts" 2>/dev/null
# Same trust-on-first-use mechanism as deployment, not proof of target approval.
ssh-keygen -lf "$preflight_dir/known_hosts" | awk '{print "SSH host fingerprint: " $2}'
manifest=$(node scripts/production-preflight.mjs --manifest)
[[ "$manifest" =~ ^[A-Za-z0-9+/=]+$ ]] || exit 2
remote_status=0
ssh -T -o BatchMode=yes -o ConnectTimeout=10 -o ConnectionAttempts=1 -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$preflight_dir/known_hosts" \
  "$EC2_USER@$EC2_HOST" "cd /home/ubuntu/GrihaBandhu-backend && PREFLIGHT_MANIFEST=$manifest node --input-type=module" \
  < scripts/production-preflight.mjs > "$preflight_dir/report.json" 2> "$preflight_dir/ssh.stderr" || remote_status=$?
# Never cat raw SSH output/errors. Parse and reconstruct an allowlisted report.
render_status=0
node scripts/production-preflight.mjs --render "$preflight_dir/report.json" > "$preflight_dir/safe.json" || render_status=$?
cat "$preflight_dir/safe.json"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  { echo 'Read-only evidence; this workflow never approves or starts deployment.'; echo '```json'; cat "$preflight_dir/safe.json"; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
fi
if [[ "$remote_status" -ne 0 || "$render_status" -ne 0 ]]; then
  echo '::error::Readiness is blocked; review the sanitized evidence and operational prerequisites.'
  exit 2
fi
