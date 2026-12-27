#!/bin/bash
# Vercel "Ignored Build Step" (apps/web/vercel.json ignoreCommand; runs from apps/web).
# Exit 0 = skip this deployment, anything else = build it.

# Preview deployments are off, as the dashboard setting this replaces had them, except the
# test site (ARK-01): the branch test-site, which the release pipeline points at each new version
# (docs/ops/releases.md), and what scripts/deploy-test-site.mjs asks for by setting this variable
# on the one deployment. next.config.ts refuses to build either on the live database.
if [ "$VERCEL_ENV" = "preview" ] && { [ "$WONDERARK_TEST_SITE" = "1" ] || [ "$VERCEL_GIT_COMMIT_REF" = "test-site" ]; }; then
  echo "Test site: building."
  exit 1
fi
if [ "$VERCEL_ENV" != "production" ]; then
  echo "Preview deployment: skipped."
  exit 0
fi

# Production: skip when nothing the app is built from changed since the last successful
# production deployment -- docs, migrations (applied to Supabase separately), CI config
# and tests don't reach the bundle. No previous SHA, or one the shallow clone
# doesn't have (git exits 128), builds.
if [ -z "$VERCEL_GIT_PREVIOUS_SHA" ]; then
  echo "No previous deployment to compare with: building."
  exit 1
fi
# A redeploy of the commit already live is deliberate -- usually to pick up a changed
# environment variable, which only reaches the app through a new build.
if [ "$VERCEL_GIT_PREVIOUS_SHA" = "$VERCEL_GIT_COMMIT_SHA" ]; then
  echo "Redeploy of $VERCEL_GIT_COMMIT_SHA: building."
  exit 1
fi
git diff --quiet --no-renames "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- . ../../packages ../../package.json ../../package-lock.json \
  ':(exclude)e2e' ':(exclude)smoke' ':(exclude)tests' ':(exclude)playwright.config.ts' ':(exclude)playwright.smoke.config.ts' \
  ':(top,exclude,glob)**/*.test.ts' ':(top,exclude,glob)**/*.test.tsx'
status=$?
if [ "$status" -eq 0 ]; then
  echo "Nothing but tests changed under apps/web, packages/ or the root package files since $VERCEL_GIT_PREVIOUS_SHA: skipped."
  exit 0
fi
echo "App inputs changed since $VERCEL_GIT_PREVIOUS_SHA (git diff exit $status): building."
exit 1
