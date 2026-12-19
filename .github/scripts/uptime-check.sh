#!/usr/bin/env bash
# Uptime probe, run by .github/workflows/uptime.yml. The workflow runs it a
# second time, on a fresh runner, when the first pass fails: GitHub runners
# sometimes cannot reach the VPS at all (TCP connect timeout) while real
# visitors are being served — 20/11, 16/12, 17/12 and 19/12/2026.
# LEVEL=warning on the first pass so only the recheck raises errors.
set -u
LEVEL="${LEVEL:-error}"

check_health() {
  # Three tries a minute apart: a deploy recreates the API, and that
  # minute is not an outage.
  for attempt in 1 2 3; do
    body=$(curl -fsS --max-time 15 -H "X-Health-Token: ${HEALTH_TOKEN}" https://api.geeketoys.com.br/health) && ok=1 || ok=0
    if [ "$ok" = 1 ] && echo "$body" | python3 -c '
import json, sys
h = json.load(sys.stdin)
problems = []
if "payments" not in h: problems.append("sem detalhe: secret HEALTH_TOKEN")
if h.get("status") != "ok": problems.append("status=%s" % h.get("status"))
p = h.get("payments") or {}
if p.get("status") != "ok": problems.append("payments=%s" % p.get("status"))
if p.get("reconcileStale"): problems.append("conciliação parada desde %s" % p.get("lastReconcile"))
for job, s in (h.get("jobs") or {}).items():
    if s.get("stale") is True: problems.append("tarefa %s sem sucesso desde %s" % (job, s.get("lastOk")))
if problems:
    print("%d problema(s); detalhe em /health com o token" % len(problems)); sys.exit(1)
print("ok")
'; then return 0; fi
    echo "attempt $attempt failed"
    [ "$attempt" = 3 ] || sleep 60
  done
  echo "::${LEVEL}::API unhealthy after 3 attempts (detalhe: /health com o token)"
  return 1
}

check_spas() {
  local fail=0
  for url in https://shop.geeketoys.com.br/ https://club.geeketoys.com.br/ https://adm.geeketoys.com.br/; do
    code=000
    for attempt in 1 2 3; do
      code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$url" || true)
      [ "$code" = 200 ] && break
      sleep 30
    done
    echo "$url → $code"
    [ "$code" = 200 ] || { echo "::${LEVEL}::$url answered $code"; fail=1; }
  done
  return $fail
}

check_cert() {
  end=$(echo | openssl s_client -connect api.geeketoys.com.br:443 -servername api.geeketoys.com.br 2>/dev/null \
    | openssl x509 -noout -enddate | cut -d= -f2)
  days=$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 ))
  echo "certificate expires $end ($days days)"
  if [ "$days" -lt 14 ]; then
    echo "::${LEVEL}::TLS certificate expires in $days days — certbot renewal is failing"
    return 1
  fi
}

rc=0
check_health || rc=1
check_spas || rc=1
check_cert || rc=1
exit $rc
