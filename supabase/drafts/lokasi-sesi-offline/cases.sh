# Sourced by run-isolated.sh (uses $here, sql()). Each case prints PASS or exits non-zero.
pass() { printf 'PASS %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; exit 1; }
need() { [[ -f $here/$1 ]] || fail "missing $1"; }
need 00_preflight.sql; need 01_apply.sql; need 02_rollback.sql
ok()  { sql -c "$2" >/dev/null 2>&1 && pass "$1" || fail "$1"; }
bad() { sql -c "$2" >/dev/null 2>&1 && fail "$1 (accepted)" || pass "$1"; }
snap() { sql -Atc "SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM (SELECT id,batch_id,order_number,title,description,format,scheduled_at,created_at,session_type,meeting_link,status FROM public.sessions) t"; }
cols() { sql -Atc "SELECT string_agg(column_name||':'||data_type, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='sessions'"; }
cons() { sql -Atc "SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint WHERE conrelid='public.sessions'::regclass"; }

sql -f - < "$here/00_preflight.sql" >/dev/null && pass "preflight passes before apply" || fail "preflight before"
cols0=$(cols); cons0=$(cons); snap0=$(snap)
sql -f - < "$here/01_apply.sql" >/dev/null && pass "apply succeeds" || fail "apply"
sql -f - < "$here/00_preflight.sql" >/dev/null 2>&1 && fail "preflight after apply (passed)" || pass "preflight fails after apply"
sql -f - < "$here/01_apply.sql" >/dev/null 2>&1 && fail "second apply (succeeded)" || pass "second apply fails cleanly (guard)"
[[ $(cons) == *sessions_location_type_check* && $(cons) == *sessions_location_maps_url_check* ]] && pass "constraints present after failed 2nd apply" || fail "constraints"
[[ $(snap) == "$snap0" ]] && pass "existing rows untouched" || fail "existing rows changed"
[[ $(sql -Atc "SELECT count(*) FROM public.sessions WHERE location_type IS NOT NULL OR location_name IS NOT NULL OR location_maps_url IS NOT NULL") == 0 ]] && pass "existing rows have NULL location" || fail "existing location not null"

I="INSERT INTO public.sessions (order_number,title,format,session_type,location_type,location_name,location_maps_url) VALUES"
ok "online with NULL location" "$I (4,'t','online','online',NULL,NULL,NULL)"
ok "offline NULL location (Lokasi menyusul)" "$I (4,'t','offline','offline',NULL,NULL,NULL)"
ok "offline kantor" "$I (5,'t','offline','offline','kantor',NULL,NULL)"
for u in https://maps.app.goo.gl/abc123 https://goo.gl/maps/abc https://maps.google.com/?q=x https://maps.google.com https://www.google.com/maps/place/A+B https://google.com/maps?q=1 "https://www.google.com/maps/@-6.2,106.8,15z"; do
  ok "luar url $u" "$I (6,'t','offline','offline','luar','Cafe',\$\$$u\$\$)"
done
ok "luar name 200 chars" "$I (6,'t','offline','offline','luar',repeat('a',200),'https://maps.app.goo.gl/x')"
bad "location on online session" "$I (7,'t','online','online','kantor',NULL,NULL)"
bad "luar on online session" "$I (7,'t','online','online','luar','X','https://maps.app.goo.gl/x')"
bad "location on NULL session_type" "$I (7,'t','offline',NULL,'kantor',NULL,NULL)"
bad "name only on offline without type" "$I (7,'t','offline','offline',NULL,'X',NULL)"
bad "luar without name" "$I (7,'t','offline','offline','luar',NULL,'https://maps.app.goo.gl/x')"
bad "luar blank name" "$I (7,'t','offline','offline','luar','   ','https://maps.app.goo.gl/x')"
bad "luar empty name" "$I (7,'t','offline','offline','luar','','https://maps.app.goo.gl/x')"
bad "luar name 201 chars" "$I (7,'t','offline','offline','luar',repeat('a',201),'https://maps.app.goo.gl/x')"
bad "luar without url" "$I (7,'t','offline','offline','luar','X',NULL)"
bad "kantor with url" "$I (7,'t','offline','offline','kantor',NULL,'https://maps.app.goo.gl/x')"
bad "kantor with name" "$I (7,'t','offline','offline','kantor','X',NULL)"
bad "unknown type" "$I (7,'t','offline','offline','rumah',NULL,NULL)"
for u in http://maps.google.com/x https://evil.com/maps https://maps.google.com.evil.com/x https://evil.com/?https://maps.google.com/ 'javascript:alert(1)' https://google.com/mapsx https://google.com/ https://goo.gl/other https://maps.google.com@evil.com/ 'https://maps.google.com/a b' ftp://maps.google.com/ ''; do
  bad "luar url rejected [$u]" "$I (7,'t','offline','offline','luar','X',\$\$$u\$\$)"
done
bad "luar url > 2048" "$I (7,'t','offline','offline','luar','X','https://maps.google.com/'||repeat('a',2030))"
ok  "luar url = 2048" "$I (7,'t','offline','offline','luar','X','https://maps.google.com/'||repeat('a',2048-24))"
# UPDATE path
ok "update offline row to luar" "UPDATE public.sessions SET location_type='luar',location_name='Z',location_maps_url='https://goo.gl/maps/q' WHERE id='00000000-0000-0000-0000-0000000000a1'"
bad "update online row with location" "UPDATE public.sessions SET location_type='kantor' WHERE id='00000000-0000-0000-0000-0000000000a2'"
bad "switch to online keeping location" "UPDATE public.sessions SET session_type='online' WHERE id='00000000-0000-0000-0000-0000000000a1'"
# RLS + column privileges as authenticated
[[ $(sql -Atc "SELECT has_column_privilege('authenticated','public.sessions','location_name','UPDATE') AND has_column_privilege('authenticated','public.sessions','location_type','INSERT') AND has_column_privilege('authenticated','public.sessions','location_maps_url','SELECT')") == t ]] && pass "authenticated has column privileges on new columns" || fail "column privs"
[[ $(sql -Atc "SELECT has_column_privilege('anon','public.sessions','location_name','SELECT')") == f ]] && pass "anon has no access" || fail "anon access"
auth() { sql -Atc "SET ROLE authenticated; SET app.admin='$1'; $2"; }
[[ $(auth on "UPDATE public.sessions SET location_type='kantor',location_name=NULL,location_maps_url=NULL WHERE id='00000000-0000-0000-0000-0000000000a1' RETURNING 1") == 1 ]] && pass "admin stub writes new columns under RLS" || fail "admin write"
[[ $(auth off "WITH u AS (UPDATE public.sessions SET location_type='kantor' WHERE id='00000000-0000-0000-0000-0000000000a3' RETURNING 1) SELECT count(*) FROM u") == 0 ]] && pass "non-admin write blocked by RLS (0 rows)" || fail "non-admin write"

# rollback
sql -c "DELETE FROM public.sessions WHERE order_number > 3 OR id='00000000-0000-0000-0000-0000000000a1'" >/dev/null
sql -f - < "$here/02_rollback.sql" >/dev/null && pass "rollback succeeds" || fail "rollback"
[[ $(cols) == "$cols0" ]] && pass "rollback restores columns" || fail "rollback columns"
[[ $(cons) == "$cons0" ]] && pass "rollback restores constraints" || fail "rollback constraints"
sql -f - < "$here/00_preflight.sql" >/dev/null && pass "preflight passes again after rollback" || fail "preflight after rollback"
printf 'ALL PASS\n'
