#!/usr/bin/env python3
"""Overlay the captured LMS tables/policies on the existing placement fixture."""
import json
from pathlib import Path

here = Path(__file__).resolve().parent
base = here.parents[2] / '.superpowers/sdd/2026-11-29-lms-rls-and-stage4/prod-baseline'
catalog = json.loads((base / 'catalog.json').read_text())
tables = sorted({p['table'] for p in catalog['policies'] if p['name'] == 'Allow delete for authenticated users' and p['using'] == 'app_is_lms_member()'})
assert len(tables) == 26
existing = {'batch_mentors', 'batches', 'enrollments', 'programs', 'sessions'}


def ident(name):
    return '"' + name.replace('"', '""') + '"'


def policy(p):
    cmd = dict(r='SELECT', a='INSERT', w='UPDATE', d='DELETE', **{'*': 'ALL'})[p['cmd']]
    return (f"CREATE POLICY {ident(p['name'])} ON public.{p['table']} AS "
            f"{'PERMISSIVE' if p['permissive'] else 'RESTRICTIVE'} FOR {cmd} TO {p['roles'][1:-1]}"
            + (f" USING ({p['using']})" if p['using'] else '')
            + (f" WITH CHECK ({p['check']})" if p['check'] else '') + ';')


if __name__ == '__main__':
    import sys

    for name, ddl in catalog['helpers'].items():
        fn = base / ('fn-' + name[:-2] + '.sql')
        raw = fn.read_bytes().decode()
        assert raw.rstrip().removesuffix(';') == ddl.rstrip(), fn
        # Stream bytes: the captured prosrc includes CRLF inside its dollar quotes.
        sys.stdout.buffer.write(raw.encode() + b'\n')
    sys.stdout.flush()
    enums = {
        'attendance_source': "'qr','manual','qr_scan','manual_override','roll_call_online'",
        'material_type': "'video','pdf','link','slide','image','video_embed','zip','youtube'",
        'weight_request_status': "'pending','approved','rejected'",
    }
    for name, values in enums.items():
        print(f'CREATE TYPE public.{name} AS ENUM ({values});')
    for t in sorted(set(tables) - existing):
        cols = [c.split(':', 1) for c in catalog['columns'][t]]
        cols = [f'{ident(n)} {typ}' + (' PRIMARY KEY DEFAULT gen_random_uuid()' if n == 'id' else '') for n, typ in cols]
        print(f'CREATE TABLE public.{t} ({", ".join(cols)});')
    for t in sorted(set(tables) - existing):
        for fk in catalog['fks']:
            if fk['t'] == t:
                print(f'ALTER TABLE public.{t} ADD {fk["def"]};')
    print('''DO $$ DECLARE p record; BEGIN
      FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'
        AND tablename = ANY (string_to_array(current_setting('fixture.targets'), ',')) LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
      END LOOP;
    END $$;'''.replace("current_setting('fixture.targets')", "'" + ','.join(tables) + "'"))
    for t in tables:
        info = catalog['rls'][t]
        assert info['rls'] and not info['force']
        assert info['acl'] == '{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}'
        print(f'ALTER TABLE public.{t} ENABLE ROW LEVEL SECURITY;')
        print(f'GRANT ALL ON public.{t} TO postgres, anon, authenticated, service_role;')
    for p in catalog['policies']:
        if p['table'] in tables:
            print(policy(p))
