#!/usr/bin/env bash
# Real PostgREST 14.1 smoke for every Admin session-client query (mocks cannot detect relationship errors).
# Local only: synthetic fixture, ports bound to 127.0.0.1, containers removed at exit.
set -euo pipefail
cd -- "$(dirname -- "$0")"
pod=e17-pgrst-smoke port=3999
podman pod rm -f "$pod" >/dev/null 2>&1 || true
trap 'podman pod rm -f "$pod" >/dev/null 2>&1 || true' EXIT
podman pod create --name "$pod" -p 127.0.0.1:$port:3000 >/dev/null
podman run -d --pod "$pod" --name "$pod-db" --pull never -e POSTGRES_HOST_AUTH_METHOD=trust docker.io/library/postgres:17 >/dev/null
sql() { podman exec -i "$pod-db" psql -X -q -U postgres --set=ON_ERROR_STOP=1 "$@"; }
for _ in $(seq 60); do sql -Atc 'select 1' </dev/null >/dev/null 2>&1 && [[ $(podman exec "$pod-db" pgrep -x postgres | head -n1) == 1 ]] && break; sleep 1; done
sql < local-fixture.sql
sql < ../mentoring-auto-placement/prod-baseline/app_is_admin.sql
sql -c 'revoke execute on function public.app_is_admin() from public, anon; grant execute on function public.app_is_admin() to authenticated, service_role' </dev/null
sql < 01_apply.sql
sql <<'SQL'
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), current_setting('request.jwt.claims', true)::json->>'sub')::uuid $$;
CREATE ROLE authenticator LOGIN NOINHERIT;
GRANT anon, authenticated, service_role TO authenticator;
SET ROLE service_role;
SELECT public.create_registration_form_v1('00000000-0000-0000-0000-000000000001','smoke-form','Smoke');
SQL
secret=$(head -c 48 /dev/urandom | base64 | tr -d '\n/+=')
podman run -d --pod "$pod" --name "$pod-api" --pull never -e PGRST_DB_URI=postgres://authenticator@localhost:5432/postgres \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$secret" docker.io/postgrest/postgrest:v14.1 >/dev/null
jwt() { SECRET="$secret" SUB="$1" node -e '
const c=require("crypto"),b=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const h=b({alg:"HS256",typ:"JWT"}),p=b({sub:process.env.SUB,role:"authenticated",exp:Math.floor(Date.now()/1e3)+600});
console.log(h+"."+p+"."+c.createHmac("sha256",process.env.SECRET).update(h+"."+p).digest("base64url"))'; }
admin=$(jwt 00000000-0000-0000-0000-000000000001); siswa=$(jwt 00000000-0000-0000-0000-000000000002)
for _ in $(seq 30); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 1; done
form=$(sql -Atc "select id from registration_forms where slug='smoke-form'" </dev/null)
fail=0
check() { # name expected_status token path [extra curl args]
  local name=$1 want=$2 token=$3 path=$4; shift 4
  local out code; out=$(curl -s -w '\n%{http_code}' -H "Authorization: Bearer $token" "$@" "http://127.0.0.1:$port$path"); code=${out##*$'\n'}
  if [[ $code == "$want" ]]; then echo "PASS $name ($code) ${out%$'\n'*}" | cut -c1-260; else echo "FAIL $name want=$want got=$code ${out%$'\n'*}" | cut -c1-400; fail=1; fi
}
Q='id,form_id,status,submitted_at,answers,definition_snapshot'
check list-forms 200 "$admin" "/registration_forms?select=id,slug,title,is_open,registration_responses(count)&order=created_at.desc,id.desc" -H 'Prefer: count=exact' -H 'Range: 0-29'
check getForm-new 200 "$admin" "/registration_forms?select=id,slug,title,description,theme_color,header_image_path,is_open,definition_version,sections:registration_form_sections(id,position,title,description,archived_at,questions:registration_form_questions(id,section_id,position,type,label,help_text,required,options,system_key,archived_at))&id=eq.$form&sections.archived_at=is.null&sections.questions.archived_at=is.null" -H 'Accept: application/vnd.pgrst.object+json'
check getForm-old-is-broken 400 "$admin" "/registration_forms?select=id,sections:registration_form_sections(id),questions:registration_form_questions(id)&id=eq.$form"
check header-route-form 200 "$admin" "/registration_forms?select=id&id=eq.$form"
check responses-form 200 "$admin" "/registration_forms?select=id,title&id=eq.$form"
check responses-count-head 200 "$admin" "/registration_responses?select=id&form_id=eq.$form&status=eq.baru" -I -H 'Prefer: count=exact'
check responses-page 200 "$admin" "/registration_responses?select=$Q&form_id=eq.$form&order=submitted_at.desc,id.desc" -H 'Prefer: count=exact' -H 'Range: 0-24'
check responses-batch 200 "$admin" "/registration_responses?select=$Q&form_id=eq.$form&id=in.(00000000-0000-0000-0000-000000000009)&order=submitted_at.desc,id.desc&limit=1"
check response-files 200 "$admin" "/registration_response_files?select=id,form_id,response_id,question_id,storage_path,mime_type,size_bytes&form_id=eq.$form&response_id=eq.00000000-0000-0000-0000-000000000009"
check status-rows 200 "$admin" "/registration_responses?select=id,form_id,status&form_id=eq.$form&id=in.(00000000-0000-0000-0000-000000000009)"
check siswa-sees-no-form 200 "$siswa" "/registration_forms?select=id&id=eq.$form"
[[ $(curl -s -H "Authorization: Bearer $siswa" "http://127.0.0.1:$port/registration_forms?select=id") == '[]' ]] && echo 'PASS siswa gets empty list' || { echo 'FAIL siswa can read forms'; fail=1; }
exit $fail
