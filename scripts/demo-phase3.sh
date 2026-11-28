#!/usr/bin/env bash
# Phase 3 e-mail demo (README "Demo of phase 3"): triggers E01, E06, E02, E07, E07b and E08 through the real API,
# runs the mail worker once and lists what Mailpit received. Usage:
#   OWNER_EMAIL=… OWNER_PASSWORD=… [API=http://127.0.0.1:8180/api/v1 ORIGIN=http://localhost:5180] scripts/demo-phase3.sh
# The API's .env needs WEB_URL/ALLOWED_ORIGINS for ORIGIN and E08_DELAY_MINUTES=0 (else E08 waits 15 min).
set -euo pipefail
API=${API:-http://127.0.0.1:8180/api/v1}
ORIGIN=${ORIGIN:-http://localhost:5180}
MAILPIT=${MAILPIT:-http://127.0.0.1:8025}
WT=${WT:-$(cd "$(dirname "$0")/.." && pwd)}
J=$(mktemp -d)
EMAIL="demo-$(date +%s)@example.cz"
j() { php -r '$d=json_decode(stream_get_contents(STDIN),true); foreach(explode(".", $argv[1]) as $k){ $d=$d[$k]??null; } echo is_scalar($d)||$d===null ? $d : json_encode($d, JSON_UNESCAPED_UNICODE);' "$1"; }
post() { curl -s -b $J/c -c $J/c -H "Origin: $ORIGIN" -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -X "${3:-POST}" -d "$2" "$API$1"; }

curl -s -c $J/c "$API/csrf" >/dev/null
CSRF=$(awk '/bakery_csrf/ {print $7}' $J/c)
B=$(printf '{"name":"Jana Ukázková","email":"%s","password":"Rohlik-2026","phone":"601 234 567"}' "$EMAIL")
echo "E01 sign-up: $(post /auth/register "$B" | j customer.email)"

DAY=$(curl -s $API/public/days | j firstBookable)
PRODUCTS=$(curl -s "$API/public/products?date=$DAY")
P1=$(echo "$PRODUCTS" | j products.0.id); P2=$(echo "$PRODUCTS" | j products.1.id)
WID=$(curl -s "$API/public/pickup-windows?date=$DAY" | j windows.0.id)
R=$(curl -s -b $J/c -H "Origin: $ORIGIN" -H "X-CSRF-Token: $CSRF" -H "Idempotency-Key: demo-$(date +%s%N)" -H 'Content-Type: application/json' \
  -d "{\"date\":\"$DAY\",\"windowId\":$WID,\"items\":[{\"productId\":$P1,\"qty\":2},{\"productId\":$P2,\"qty\":1}],\"customer\":{\"name\":\"Jana Ukázková\",\"email\":\"$EMAIL\"}}" "$API/public/reservations")
NUM=$(echo "$R" | j reservation.number); echo "E02 reservation $NUM on $DAY"
B=$(printf '{"items":[{"productId":%s,"qty":1}]}' "$P1")
echo "E07 edit: changed=$(post "/me/reservations/$NUM" "$B" PATCH | j changed)"
echo "E07b cancel: $(post "/me/reservations/$NUM/cancel" '{}' | j reservation.status)"

R2=$(curl -s -b $J/c -H "Origin: $ORIGIN" -H "X-CSRF-Token: $CSRF" -H "Idempotency-Key: demo2-$(date +%s%N)" -H 'Content-Type: application/json' \
  -d "{\"date\":\"$DAY\",\"windowId\":$WID,\"items\":[{\"productId\":$P1,\"qty\":1}],\"customer\":{\"name\":\"Jana Ukázková\",\"email\":\"$EMAIL\"}}" "$API/public/reservations")
NUM2=$(echo "$R2" | j reservation.number); echo "E02 reservation $NUM2 (to hand over)"
B=$(printf '{"email":"%s"}' "$EMAIL")
echo "E06 forgot password: $(post /auth/forgot-password "$B" | j ok)"

B=$(printf '{"email":"%s","password":"%s"}' "$OWNER_EMAIL" "$OWNER_PASSWORD")
echo "staff login: $(post /admin/auth/login "$B" | j user.email)"
CSRF=$(awk '/bakery_csrf/ {print $7}' $J/c) # rotated at login
ID=$(curl -s -b $J/c "$API/admin/reservations?date=$DAY&q=$NUM2" | j reservations.0.id)
echo "E08 Vydat #$ID: $(post "/admin/reservations/$ID/hand-over" '{}' | j reservation.status)"

php "$WT/api/bin/mail-worker.php" >/dev/null 2>&1 || true
sleep 2
echo "Mailpit, to:$EMAIL"
curl -s "$MAILPIT/api/v1/search?query=to:$EMAIL" | php -r '$d=json_decode(stream_get_contents(STDIN),true); foreach(array_reverse($d["messages"]) as $m){ echo "  ", $m["ID"], "  ", $m["Subject"], PHP_EOL; }'
rm -rf $J
