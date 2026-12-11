#!/usr/bin/env bash
# Espera el build de Amplify Hosting del commit $GITHUB_SHA en la rama $BRANCH.
# Si la rama no existe en Amplify la crea; si no aparece un build para el
# commit, lo lanza. Si el build falla, imprime sus logs y sale con error.
set -euo pipefail
: "${APP_ID:?}" "${BRANCH:?}" "${COMMIT:?}"
STAGE="${STAGE:-DEVELOPMENT}"

if ! aws amplify get-branch --app-id "$APP_ID" --branch-name "$BRANCH" >/dev/null 2>&1; then
  echo "Creando la rama $BRANCH en Amplify ($STAGE)…"
  aws amplify create-branch --app-id "$APP_ID" --branch-name "$BRANCH" --stage "$STAGE" \
    --enable-auto-build --framework React >/dev/null
fi

find_job() {
  aws amplify list-jobs --app-id "$APP_ID" --branch-name "$BRANCH" --max-items 20 \
    --query "jobSummaries[?commitId=='$COMMIT'] | [0].jobId" --output text 2>/dev/null | grep -v None || true
}

JOB=""
for i in $(seq 1 18); do # hasta ~3 min esperando que el webhook de GitHub dispare el build
  JOB="$(find_job)"
  [ -n "$JOB" ] && break
  sleep 10
done
if [ -z "$JOB" ]; then
  echo "No apareció un build para $COMMIT; lanzándolo…"
  JOB="$(aws amplify start-job --app-id "$APP_ID" --branch-name "$BRANCH" --job-type RELEASE \
    --commit-id "$COMMIT" --query 'jobSummary.jobId' --output text)"
fi
echo "Build de Amplify: job $JOB en $BRANCH"

STATUS=""
for i in $(seq 1 120); do # hasta 40 min
  STATUS="$(aws amplify get-job --app-id "$APP_ID" --branch-name "$BRANCH" --job-id "$JOB" --query 'job.summary.status' --output text)"
  case "$STATUS" in
    SUCCEED) echo "Build OK"; exit 0 ;;
    FAILED|CANCELLED) break ;;
  esac
  echo "  $(date +%H:%M:%S) $STATUS"
  sleep 20
done

echo "::error::El build de Amplify terminó en $STATUS"
aws amplify get-job --app-id "$APP_ID" --branch-name "$BRANCH" --job-id "$JOB" \
  --query 'job.steps[].[stepName,status,logUrl]' --output text | while read -r name status url; do
  echo "::group::Paso $name ($status)"
  [ "$url" != "None" ] && curl -sfL "$url" | tail -200 || echo "(sin log)"
  echo "::endgroup::"
done
exit 1
