#!/usr/bin/env bash
# Real HTTP smoke against disposable containers; no production URL or credentials.
set -euo pipefail
source "$(dirname -- "$0")/run-isolated.sh"
pod=e17-bootcamp-smoke-$$
db=$pod-db
trap 'bounded podman pod rm -f "$pod" </dev/null >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
bounded podman pod create --name "$pod" --publish 127.0.0.1::3000 </dev/null >/dev/null
bounded podman run -d --pod "$pod" --name "$db" --pull never -e POSTGRES_HOST_AUTH_METHOD=trust \
  docker.io/library/postgres:17 -c listen_addresses=127.0.0.1 -c statement_timeout=10000 </dev/null >/dev/null
fixture
sql < 00_preflight.sql
sql < 01_apply.sql

secret=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("hex"))')
PGRST_JWT_SECRET="$secret" bounded podman run -d --pod "$pod" --name "$pod-api" --pull never \
  -e PGRST_DB_URI=postgres://authenticator@127.0.0.1:5432/postgres -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET docker.io/postgrest/postgrest:v14.1 </dev/null >/dev/null
infra=$(bounded podman pod inspect --format '{{.InfraContainerID}}' "$pod" </dev/null)
addr=$(bounded podman port "$infra" 3000/tcp </dev/null)
[[ $addr =~ ^127\.0\.0\.1:[0-9]+$ ]]
http() { curl --silent --show-error --noproxy '*' --max-time 3 "$@"; }
ready=false
for ((i=0;i<35;i++)); do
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
admin_id=00000000-0000-0000-0000-000000000001
student_id=00000000-0000-0000-0000-000000000002
other_id=00000000-0000-0000-0000-000000000003
admin=$(jwt authenticated "$admin_id")
student=$(jwt authenticated "$student_id")
service=$(jwt service_role)

request() {
  local token=$1 path=$2 response; shift 2
  local -a headers=()
  if [[ -n $token ]]; then headers=(-H "Authorization: Bearer $token"); fi
  response=$(http "${headers[@]}" "$@" -w '\n%{http_code}' "http://$addr$path")
  code=${response##*$'\n'}
  body=${response%$'\n'*}
}
import_row() {
  request "$1" /rpc/bootcamp_import_participant_v1 -H 'Content-Type: application/json' --data-binary \
    "{\"p_actor_id\":\"$admin_id\",\"p_batch_id\":\"10000000-0000-0000-0000-000000000001\",\"p_user_id\":\"$2\",\"p_full_name\":\"Nama Uji\",\"p_phone\":\"081234567890\",\"p_domicile\":\"Kota Uji\",\"p_institution\":\"Instansi Uji\",\"p_current_status\":\"Mahasiswa\"}"
}
for id in "$student_id" "$other_id"; do
  import_row "$service" "$id"
  [[ $code == 200 ]] && node -e '
    const a=require("node:assert/strict"), {enrollment_id,...result}=JSON.parse(process.argv[1]);
    a.match(enrollment_id,/^[a-f0-9-]{36}$/);
    const fresh=process.argv[2]===process.argv[3];
    a.deepEqual(result,{outcome:"enrolled",existing_tier:null,existing_status:null,
      profile_filled:fresh?["full_name","phone","domicile","institution","current_status"]:["domicile","current_status"],
      profile_conflicts:fresh?[]:["full_name","phone","institution"].map(field=>({field}))});' "$body" "$id" "$student_id" ||
    { printf 'FAIL service RPC receipt: HTTP %s\n' "$code" >&2; exit 1; }
done
echo 'PASS service JWT enrolled both synthetic users; receipts expose field names only (200)'

mentor=$(jwt authenticated 00000000-0000-0000-0000-000000000004)
request "$mentor" "/users?id=eq.$student_id&select=phone,domicile,institution"
[[ $code == 200 ]] && node -e 'require("node:assert/strict").deepEqual(JSON.parse(process.argv[1]),[{phone:null,domicile:null,institution:" \t "}])' "$body" ||
  { echo 'FAIL imported values exposed through the shared users endpoint' >&2; exit 1; }
request "$mentor" "/users?id=eq.$student_id&select=current_status"
[[ $code == 400 ]] && node -e 'if(JSON.parse(process.argv[1]).code!=="42703") process.exit(1)' "$body" ||
  { echo 'FAIL shared users endpoint exposes a status column' >&2; exit 1; }
echo 'PASS mentor reads the old shared profile without imported values or status'

for role in authenticated anon; do
  token=$admin
  if [[ $role == anon ]]; then token=''; fi
  import_row "$token" 00000000-0000-0000-0000-000000000006
  [[ $code == 401 || $code == 403 ]] && node -e 'if(JSON.parse(process.argv[1]).code!=="42501") process.exit(1)' "$body" ||
    { printf 'FAIL %s RPC: HTTP %s %s\n' "$role" "$code" "$body" >&2; exit 1; }
  printf 'PASS %s cannot call RPC (%s)\n' "$role" "$code"
done

check_markers() {
  local label=$1 token=$2; shift 2
  request "$token" '/bootcamp_document_requirements?select=user_id&order=user_id'
  if [[ $code != 200 ]] || ! node -e '
    const [body,...ids]=process.argv.slice(1);
    require("node:assert/strict").deepEqual(JSON.parse(body),ids.map(user_id=>({user_id})));' "$body" "$@"; then
    printf 'FAIL %s: HTTP %s %s\n' "$label" "$code" "$body" >&2; exit 1
  fi
  printf 'PASS %s (%s)\n' "$label" "$code"
}
check_markers 'Admin sees both markers' "$admin" "$student_id" "$other_id"
check_markers 'siswa sees only own marker' "$student" "$student_id"

profiles=/bootcamp_participant_profiles
check_profiles() {
  local label=$1 token=$2; shift 2
  request "$token" "$profiles?order=user_id"
  [[ $code == 200 ]] && node -e '
    const [body,fresh,...ids]=process.argv.slice(1);
    require("node:assert/strict").deepEqual(JSON.parse(body),ids.map(user_id=>({user_id,
      phone:user_id===fresh?"081234567890":null, domicile:"Kota Uji",
      institution:user_id===fresh?"Instansi Uji":null, current_status:"Mahasiswa"})));' "$body" "$student_id" "$@" ||
    { printf 'FAIL %s: HTTP %s\n' "$label" "$code" >&2; exit 1; }
  printf 'PASS %s (%s)\n' "$label" "$code"
}
check_profiles 'Admin sees both private profiles' "$admin" "$student_id" "$other_id"
check_profiles 'owner sees only own private profile' "$student" "$student_id"
check_profiles 'unrelated user sees no private profiles' "$(jwt authenticated 00000000-0000-0000-0000-000000000005)"
mentor_batch=$(jwt authenticated 00000000-0000-0000-0000-000000000008)
for scope in in-batch out-of-batch; do
  token=$mentor_batch
  expected=1
  if [[ $scope == out-of-batch ]]; then token=$mentor; expected=0; fi
  request "$token" "/enrollments?user_id=eq.$student_id&select=id"
  [[ $code == 200 ]] && node -e 'if(JSON.parse(process.argv[1]).length!==Number(process.argv[2])) process.exit(1)' "$body" "$expected"
  check_profiles "$scope mentor sees no private profiles" "$token"
done

require_denied() {
  [[ $code == 401 || $code == 403 ]] && node -e 'if(JSON.parse(process.argv[1]).code!=="42501") process.exit(1)' "$body" ||
    { printf 'FAIL %s: HTTP %s\n' "$1" "$code" >&2; exit 1; }
}
for role in admin student service anon; do
  token=${!role-}
  if [[ $role == anon || $role == service ]]; then
    request "$token" "$profiles?select=phone"
    require_denied "$role profile read"
    printf 'PASS %s cannot read private profiles directly\n' "$role"
  fi
  request "$token" "$profiles" -H 'Content-Type: application/json' --data-binary "{\"user_id\":\"$student_id\"}"
  require_denied "$role profile insert"
  request "$token" "$profiles?user_id=eq.$student_id" -X PATCH -H 'Content-Type: application/json' --data-binary '{"phone":null}'
  require_denied "$role profile update"
  request "$token" "$profiles?user_id=eq.$student_id" -X DELETE
  require_denied "$role profile delete"
  printf 'PASS %s cannot write private profiles directly\n' "$role"
done
