#!/usr/bin/env bash
# Real HTTP; disposable DB and JWT secret, only a random localhost port is published.
set -euo pipefail
source "$(dirname -- "$0")/run-isolated.sh"
pod=e17-bootcamp-docs-smoke-$$
db=$pod-db
trap 'bounded podman pod rm -f "$pod" </dev/null >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
bounded podman pod create --name "$pod" --publish 127.0.0.1::3000 </dev/null >/dev/null
bounded podman run -d --pod "$pod" --name "$db" --pull never -e POSTGRES_HOST_AUTH_METHOD=trust \
  docker.io/library/postgres:17 -c listen_addresses=127.0.0.1 -c statement_timeout=10000 </dev/null >/dev/null
setup
sql < 00_preflight.sql
sql < 01_apply.sql

secret=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("hex"))')
PGRST_JWT_SECRET="$secret" bounded podman run -d --pod "$pod" --name "$pod-api" --pull never \
  -e PGRST_DB_URI=postgres://authenticator@127.0.0.1:5432/postgres -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET docker.io/postgrest/postgrest:v14.1 </dev/null >/dev/null
infra=$(bounded podman pod inspect --format '{{.InfraContainerID}}' "$pod" </dev/null)
addr=$(bounded podman port "$infra" 3000/tcp </dev/null)
[[ $addr =~ ^127\.0\.0\.1:[0-9]+$ ]]
http() { curl --silent --show-error --noproxy '*' --max-time 2 "$@"; }
ready=false
for ((i=0;i<25;i++)); do
  if http --fail --output /dev/null "http://$addr/" 2>/dev/null; then ready=true; break; fi
  sleep .2
done
[[ $ready == true ]] || { echo 'PostgREST not ready' >&2; exit 1; }

jwt() { SECRET="$secret" ROLE="$1" SUB="${2:-}" node -e '
const c=require("node:crypto"), b=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const claims={role:process.env.ROLE,exp:Math.floor(Date.now()/1000)+60};
if(process.env.SUB) claims.sub=process.env.SUB;
const value=b({alg:"HS256",typ:"JWT"})+"."+b(claims);
process.stdout.write(value+"."+c.createHmac("sha256",process.env.SECRET).update(value).digest("base64url"));'; }
request() {
  local token=$1 path=$2 response; shift 2
  local -a headers=()
  if [[ -n $token ]]; then headers=(-H "Authorization: Bearer $token"); fi
  response=$(http "${headers[@]}" "$@" -w '\n%{http_code}' "http://$addr$path")
  code=${response##*$'\n'}
  body=${response%$'\n'*}
}
expect_json() {
  local label=$1 expected_code=$2 expected_body=$3
  if [[ $code != "$expected_code" ]] || ! node -e '
    const [body,expected]=process.argv.slice(1).map(JSON.parse);
    require("node:assert/strict").deepEqual(body,expected);' "$body" "$expected_body"; then
    printf 'FAIL %s: HTTP %s %s\n' "$label" "$code" "$body" >&2; exit 1
  fi
  printf 'PASS %s (%s)\n' "$label" "$code"
}
expect_denied() {
  local label=$1 expected_code=$2
  if [[ $code != "$expected_code" ]] || ! node -e 'if(JSON.parse(process.argv[1]).code!=="42501") process.exit(1)' "$body"; then
    printf 'FAIL %s: HTTP %s %s\n' "$label" "$code" "$body" >&2; exit 1
  fi
  printf 'PASS %s (%s)\n' "$label" "$code"
}

student_id=00000000-0000-0000-0000-000000000002
student=$(jwt authenticated "$student_id")
other=$(jwt authenticated 00000000-0000-0000-0000-000000000003)
admin=$(jwt authenticated 00000000-0000-0000-0000-000000000001)
service=$(jwt service_role)
path=$student_id/pas_foto-a0000000-0000-4000-8000-000000000001.jpg
missing=/rpc/my_bootcamp_missing_documents_v1
record=/rpc/participant_document_record_v1
reminder=/rpc/bootcamp_reminder_blocked_users_v1
reminder_args=( -H 'Content-Type: application/json' --data-binary '{"p_user_ids":["00000000-0000-0000-0000-000000000007","00000000-0000-0000-0000-000000000003","00000000-0000-0000-0000-000000000004","00000000-0000-0000-0000-000000000002","00000000-0000-0000-0000-000000000003","00000000-0000-0000-0000-000000000006"]}' )
record_args=( -H 'Content-Type: application/json' --data-binary "{\"p_user_id\":\"$student_id\",\"p_kind\":\"pas_foto\",\"p_path\":\"$path\"}" )
sql -c "insert into storage.objects(bucket_id,name,metadata) values ('participant-documents','$path','{\"size\":1,\"mimetype\":\"image/jpeg\"}')"

request "$student" "$missing"
expect_json 'authenticated can call missing RPC' 200 '["pas_foto","ijazah"]'
request '' "$missing"
expect_denied 'anon cannot call missing RPC' 401
request "$student" "$record" "${record_args[@]}"
expect_denied 'authenticated cannot call record RPC' 403
request '' "$record" "${record_args[@]}"
expect_denied 'anon cannot call record RPC' 401
request "$service" "$record" "${record_args[@]}"
if [[ $code != 200 ]] || ! node -e '
  const v=JSON.parse(process.argv[1]);
  require("node:assert/strict").deepEqual(Object.keys(v).sort(),["kind","uploaded_at"]);
  if(v.kind!=="pas_foto" || !Number.isFinite(Date.parse(v.uploaded_at))) process.exit(1);' "$body"; then
  printf 'FAIL service records object: HTTP %s %s\n' "$code" "$body" >&2; exit 1
fi
echo 'PASS service records object (200)'
request "$student" "$missing"
expect_json 'owner sees only ijazah missing after record' 200 '["ijazah"]'
request "$other" "$missing"
expect_json 'other user still sees both kinds missing' 200 '["pas_foto","ijazah"]'
request "$service" "$reminder" "${reminder_args[@]}"
expect_json 'service reminder filters mixed IDs and includes a partially complete participant' 200 '["00000000-0000-0000-0000-000000000002","00000000-0000-0000-0000-000000000003"]'
request "$service" "$reminder" -H 'Content-Type: application/json' --data-binary '{"p_user_ids":[]}'
expect_json 'service reminder accepts empty input' 200 '[]'
request "$student" "$reminder" "${reminder_args[@]}"
expect_denied 'authenticated cannot call reminder RPC' 403
request '' "$reminder" "${reminder_args[@]}"
expect_denied 'anon cannot call reminder RPC' 401
for role in student other admin; do
  request "${!role}" '/participant_documents?select=kind'
  expected='[{"kind":"pas_foto"}]'
  if [[ $role == other ]]; then expected='[]'; fi
  expect_json "$role reads only RLS-allowed rows" 200 "$expected"
done
