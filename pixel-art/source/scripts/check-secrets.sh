#!/usr/bin/env bash
# Fails if anything that looks like a secret is tracked by git.
# Runs in CI before every build, and you can run it yourself: npm run check-secrets
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
fail=0
files=$(git ls-files)

bad_files=$(echo "$files" | grep -Ei '\.(jks|keystore|p12|pem|key)$|(^|/)(keystore|signing)\.properties$|(^|/)\.env($|\.)|client_secret.*\.json$|google-services\.json$|rclone\.conf$' | grep -v '\.env\.example$' || true)
if [ -n "$bad_files" ]; then echo "❌ Secret-looking files are tracked:"; echo "$bad_files"; fail=1; fi

# Token / key patterns: GitHub tokens, Google OAuth client secrets, private keys.
patterns='(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|gho_[A-Za-z0-9]{30,}|GOCSPX-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|ya29\.[A-Za-z0-9_-]{20,})'
hits=$(echo "$files" | grep -v '^scripts/check-secrets.sh$' | xargs -d '\n' grep -nIE "$patterns" -- 2>/dev/null || true)
if [ -n "$hits" ]; then echo "❌ Secret-looking strings found:"; echo "$hits" | cut -c1-160; fail=1; fi

[ $fail -eq 0 ] && echo "✅ No secrets found in tracked files."
exit $fail
