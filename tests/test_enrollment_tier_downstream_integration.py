#!/usr/bin/env python3
"""
Phase 4C / DB-A7 offline downstream integration contract tests.
Validates cross-artifact source bridge contracts between enrollment tier
hardening (000005, 000006) and downstream consumers (000007, 000008, 000009, 000010, 000011).

Pure offline lexical/structural verification. Zero database engine execution.
"""
from pathlib import Path
import copy
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS_DIR = ROOT / 'supabase/migrations'


class ContractValidationError(Exception):
    """Raised when an inspected source bundle violates a downstream bridge contract."""
    def __init__(self, code: str, message: str):
        super().__init__(f"[{code}] {message}")
        self.code = code
        self.message = message


def strip_sql_comments(text: str) -> str:
    """
    Remove single-line comments (-- ...) and block comments (/* ... */)
    without corrupting single-quoted string literals.
    """
    out = []
    i = 0
    n = len(text)
    while i < n:
        if text[i] == "'":
            start = i
            i += 1
            while i < n:
                if text[i] == "'":
                    if i + 1 < n and text[i + 1] == "'":
                        i += 2  # escaped ''
                    else:
                        i += 1
                        break
                else:
                    i += 1
            out.append(text[start:i])
        elif text[i:i + 2] == '--':
            i += 2
            while i < n and text[i] != '\n':
                i += 1
        elif text[i:i + 2] == '/*':
            i += 2
            while i < n and text[i:i + 2] != '*/':
                i += 1
            if i < n:
                i += 2
        else:
            out.append(text[i])
            i += 1
    return ''.join(out)


def get_policy_def(sql: str, policy_name: str) -> str:
    m = re.search(rf'CREATE\s+POLICY\s+["\']?{re.escape(policy_name)}["\']?\b.*?;', sql, re.I | re.S)
    if not m:
        raise ContractValidationError('ERR_POLICY_MISSING', f'Policy {policy_name} missing')
    return m.group(0)


def get_trigger_def(sql: str, trigger_name: str) -> str:
    m = re.search(rf'CREATE\s+TRIGGER\s+["\']?{re.escape(trigger_name)}["\']?\b.*?;', sql, re.I | re.S)
    if not m:
        raise ContractValidationError('ERR_TRIGGER_MISSING', f'Trigger {trigger_name} missing')
    return m.group(0)


def get_function_def(sql: str, signature: str) -> str:
    target = 'FUNCTION ' + signature
    pos = sql.find(target)
    if pos == -1:
        raise ContractValidationError('ERR_FUNCTION_MISSING', f'Function {signature} missing')
    start = sql.rfind('CREATE', 0, pos)
    end1 = sql.find('$function$;', pos)
    end2 = sql.find('$$;', pos)
    ends = [e for e in (end1, end2) if e != -1]
    if not ends:
        raise ContractValidationError('ERR_FUNCTION_MISSING', f'Function {signature} terminator missing')
    end = min(ends) + (len('$function$;') if min(ends) == end1 else len('$$;'))
    return sql[start:end]


class DownstreamSourceBundleValidator:
    """
    Bounded, inspectable offline source-bundle validator.
    Inspects structural and lexical contracts across migrations 000005 through 000011.
    """

    CANONICAL_TIERS = ('expert', 'complete', 'bootcamp')

    @classmethod
    def load_baseline_bundle(cls) -> dict:
        return {
            'm5': (MIGRATIONS_DIR / '20261019000005_enrollment_mutation_security.sql').read_text(),
            'm6': (MIGRATIONS_DIR / '20261019000006_explicit_enrollment_tier.sql').read_text(),
            'm7': (MIGRATIONS_DIR / '20261019000007_batch_mentor_mutation_security.sql').read_text(),
            'm8': (MIGRATIONS_DIR / '20261019000008_enrollment_read_isolation.sql').read_text(),
            'm9': (MIGRATIONS_DIR / '20261019000009_chat_membership_mutation_security.sql').read_text(),
            'm10': (MIGRATIONS_DIR / '20261019000010_chat_access_isolation.sql').read_text(),
            'm11': (MIGRATIONS_DIR / '20261019000011_certificate_mutation_security.sql').read_text(),
        }

    @classmethod
    def validate_canonical_tiers_and_null_preservation(cls, bundle: dict):
        """
        Contract 1:
        - Migration 6 defines CHECK with exactly ('expert', 'complete', 'bootcamp') or NULL.
        - Migration 6 tier column added without DEFAULT.
        - Migration 6 guard refuses INSERT with NULL tier and UPDATE clearing non-null tier to NULL.
        - Legacy NULL rows preserved (no blanket backfill/UPDATE).
        - Chat 9 and 10 enforce canonical tiers and fail closed on NULL/unverified.
        - Junior is rejected from enrollment tiers.
        """
        m6_clean = strip_sql_comments(bundle['m6'])
        m9_clean = strip_sql_comments(bundle['m9'])
        m10_clean = strip_sql_comments(bundle['m10'])

        # 1. Check CHECK constraint in m6
        if not re.search(r"CHECK\s*\(\s*tier\s+IS\s+NULL\s+OR\s+tier\s+IN\s*\(\s*'expert'\s*,\s*'complete'\s*,\s*'bootcamp'\s*\)\s*\)", m6_clean, re.I):
            raise ContractValidationError('ERR_CANONICAL_TIERS', 'Migration 6 CHECK constraint does not enforce exact canonical tiers.')

        if 'junior' in m6_clean.lower():
            raise ContractValidationError('ERR_JUNIOR_TIER_FORBIDDEN', 'Migration 6 contains junior tier in non-comment SQL.')

        # 2. Tier column has no DEFAULT
        if re.search(r'(?i)ADD\s+COLUMN\s+tier\b[^;]*\bDEFAULT\b', m6_clean):
            raise ContractValidationError('ERR_TIER_NO_DEFAULT', 'Migration 6 adds tier column with illegal DEFAULT value.')

        # 3. Guard enforces NULL refusal on INSERT and clearing on UPDATE
        m6_guard_fn = get_function_def(m6_clean, 'public.guard_enrollment_tier_required()')
        if not re.search(r"IF\s+TG_OP\s*=\s*'INSERT'\s+AND\s+NEW\.tier\s+IS\s+NULL\s+THEN", m6_guard_fn):
            raise ContractValidationError('ERR_TIER_GUARD_NULL_INSERT', 'Migration 6 tier guard INSERT NULL conjunct tampered or missing.')
        if not re.search(r"ELSIF\s+TG_OP\s*=\s*'UPDATE'\s+AND\s+OLD\.tier\s+IS\s+NOT\s+NULL\s+AND\s+NEW\.tier\s+IS\s+NULL\s+THEN", m6_guard_fn):
            raise ContractValidationError('ERR_TIER_GUARD_CLEARING_NULL', 'Migration 6 tier guard UPDATE clearing NULL conjunct tampered or missing.')

        # 4. No blanket backfill on enrollments
        updates = re.findall(r'(?i)\bUPDATE\s+public\.enrollments\b[^;]+;', m6_clean)
        for upd in updates:
            if 'WHERE id = p_enrollment_id' not in upd:
                raise ContractValidationError('ERR_BLANKET_BACKFILL_DETECTED', f'Illegal blanket UPDATE detected in migration 6: {upd}')

        # 5. Chat 9: no tier IS NULL bypass, canonical tiers, and active status for peer students
        if 'tier IS NULL' in m9_clean:
            raise ContractValidationError('ERR_CHAT_TIER_NULL_BYPASS', 'Migration 9 contains illegal tier IS NULL bypass.')
        m9_rpc = get_function_def(m9_clean, 'public.get_or_create_direct_chat_room(p_counterpart_id uuid)')
        if not re.search(r"e1\.tier\s+IN\s*\(\s*'expert'\s*,\s*'complete'\s*,\s*'bootcamp'\s*\)", m9_rpc) or \
           not re.search(r"e2\.tier\s+IN\s*\(\s*'expert'\s*,\s*'complete'\s*,\s*'bootcamp'\s*\)", m9_rpc):
            raise ContractValidationError('ERR_CHAT_CANONICAL_TIERS', 'Chat contact creation in migration 9 does not filter by canonical tiers.')
        if not re.search(r"e1\.status\s*=\s*'aktif'", m9_rpc) or not re.search(r"e2\.status\s*=\s*'aktif'", m9_rpc):
            raise ContractValidationError('ERR_CHAT_ACTIVE_STATUS', 'Chat contact creation in migration 9 does not require active status.')

        # 6. Chat 10: no tier IS NULL bypass, canonical tiers enforced
        if 'tier IS NULL' in m10_clean:
            raise ContractValidationError('ERR_CHAT_TIER_NULL_BYPASS', 'Migration 10 contains illegal tier IS NULL bypass.')
        if not re.search(r"tier\s+IN\s*\(\s*'expert'\s*,\s*'complete'\s*,\s*'bootcamp'\s*\)", m10_clean):
            raise ContractValidationError('ERR_CHAT_TIER_REQUIRED', 'Chat access in migration 10 does not filter by canonical tiers.')

    @classmethod
    def validate_mutation_policies_and_select_lifecycle(cls, bundle: dict):
        """
        Contract 2:
        - Migrations 5 and 6 replace ONLY mutation policies on enrollments with authenticated admin policies.
        - Migrations 5 and 6 RETAIN legacy broad SELECT policy ("Allow select for authenticated users" with app_is_lms_member).
        - Migration 8 isolates enrollment SELECT with enrollments_scoped_select.
        """
        m5_clean = strip_sql_comments(bundle['m5'])
        m6_clean = strip_sql_comments(bundle['m6'])
        m8_clean = strip_sql_comments(bundle['m8'])

        # In m5, mutation policies are admin-only with exact WITH CHECK / USING
        ins_pol = get_policy_def(m5_clean, 'enrollments_admin_insert')
        if not re.search(r'FOR\s+INSERT\s+TO\s+authenticated', ins_pol, re.I) or \
           not re.search(r'WITH\s+CHECK\s*\(\s*auth\.uid\(\)\s+IS\s+NOT\s+NULL\s+AND\s+(?:public\.)?app_is_admin\(\)\s*\)', ins_pol):
            raise ContractValidationError('ERR_MUTATION_POLICY_GUARD', 'm5 enrollments_admin_insert WITH CHECK guard weakened.')

        upd_pol = get_policy_def(m5_clean, 'enrollments_admin_update')
        if not re.search(r'FOR\s+UPDATE\s+TO\s+authenticated', upd_pol, re.I) or \
           not re.search(r'USING\s*\(\s*auth\.uid\(\)\s+IS\s+NOT\s+NULL\s+AND\s+(?:public\.)?app_is_admin\(\)\s*\)', upd_pol) or \
           not re.search(r'WITH\s+CHECK\s*\(\s*auth\.uid\(\)\s+IS\s+NOT\s+NULL\s+AND\s+(?:public\.)?app_is_admin\(\)\s*\)', upd_pol):
            raise ContractValidationError('ERR_MUTATION_POLICY_GUARD', 'm5 enrollments_admin_update guard weakened.')

        del_pol = get_policy_def(m5_clean, 'enrollments_admin_delete')
        if not re.search(r'FOR\s+DELETE\s+TO\s+authenticated', del_pol, re.I) or \
           not re.search(r'USING\s*\(\s*auth\.uid\(\)\s+IS\s+NOT\s+NULL\s+AND\s+(?:public\.)?app_is_admin\(\)\s*\)', del_pol):
            raise ContractValidationError('ERR_MUTATION_POLICY_GUARD', 'm5 enrollments_admin_delete guard weakened.')

        # Broad SELECT must be preserved in 5 and 6 (not prematurely dropped)
        for label, text in (('m5', m5_clean), ('m6', m6_clean)):
            if re.search(r'DROP\s+POLICY\s+["\']?(?:Allow select for authenticated users|Users can view own enrollments)["\']?\s+ON\s+public\.enrollments', text, re.I):
                raise ContractValidationError('ERR_SELECT_LIFECYCLE_DRIFT', f'{label} prematurely drops broad SELECT policy before migration 8.')

        # In m8, broad SELECT is replaced by enrollments_scoped_select
        if not re.search(r'DROP\s+POLICY\s+["\']?(?:Allow select for authenticated users|Users can view own enrollments)["\']?\s+ON\s+public\.enrollments', m8_clean, re.I):
            raise ContractValidationError('ERR_READ_ISOLATION_MISSING', 'Migration 8 does not drop broad SELECT policy on enrollments.')

        m8_scoped_pol = get_policy_def(m8_clean, 'enrollments_scoped_select')
        m8_using_match = re.search(r'USING\s*\((.*?)\)\s*;', m8_scoped_pol, re.S)
        if not m8_using_match:
            raise ContractValidationError('ERR_SCOPED_SELECT_DEF', 'm8 enrollments_scoped_select USING missing.')
        using_expr = re.sub(r'\s+', ' ', m8_using_match.group(1)).strip()
        if re.search(r'\btrue\s+OR\b', using_expr) or re.search(r'\bOR\s+true\b', using_expr):
            raise ContractValidationError('ERR_SCOPED_SELECT_TRUE', 'm8 scoped select has true bypass.')
        if not re.search(r'user_id\s*=\s*auth\.uid\(\)', using_expr) or \
           not re.search(r'(?:public\.)?app_is_admin\(\)', using_expr) or \
           not re.search(r'(?:public\.)?app_is_assigned_mentor\s*\(\s*batch_id\s*\)', using_expr):
            raise ContractValidationError('ERR_SCOPED_SELECT_CONJUNCTS', 'm8 scoped select missing owner, admin, or assigned mentor conjunct.')

    @classmethod
    def validate_trigger_signatures_and_modes(cls, bundle: dict):
        """
        Contract 3:
        - guard_users_role(): SECURITY DEFINER, trigger tgtype 23 (BEFORE INSERT OR UPDATE).
        - guard_enrollment_mutation(): SECURITY DEFINER, trigger tgtype 31 (BEFORE INSERT OR UPDATE OR DELETE).
        - guard_enrollment_tier_required(): SECURITY INVOKER (prosecdef=false), trigger tgtype 23 (BEFORE INSERT OR UPDATE).
        - guard_batch_mentor_mutation(): SECURITY DEFINER, trigger tgtype 31 (BEFORE INSERT OR UPDATE OR DELETE).
        - Migrations 8, 9, and 10 strictly precheck all 4 triggers with these exact attributes.
        """
        m5_clean = strip_sql_comments(bundle['m5'])
        m6_clean = strip_sql_comments(bundle['m6'])
        m7_clean = strip_sql_comments(bundle['m7'])
        m8_clean = strip_sql_comments(bundle['m8'])
        m9_clean = strip_sql_comments(bundle['m9'])
        m10_clean = strip_sql_comments(bundle['m10'])

        # Producer m5: guard_enrollment_mutation is SECURITY DEFINER, tgtype 31
        m5_fn = get_function_def(m5_clean, 'public.guard_enrollment_mutation()')
        if 'SECURITY DEFINER' not in m5_fn:
            raise ContractValidationError('ERR_TRIGGER_SECURITY_MODE', 'Migration 5 guard_enrollment_mutation must be SECURITY DEFINER.')
        m5_trg = get_trigger_def(m5_clean, 'guard_enrollment_mutation_trg')
        if not re.search(r'BEFORE\s+INSERT\s+OR\s+UPDATE\s+OR\s+DELETE\s+ON\s+public\.enrollments', m5_trg, re.I) or \
           not re.search(r'EXECUTE\s+FUNCTION\s+public\.guard_enrollment_mutation\(\)', m5_trg, re.I):
            raise ContractValidationError('ERR_TRIGGER_BINDING', 'Migration 5 trigger binding or timing wrong.')

        # Producer m6: guard_enrollment_tier_required is SECURITY INVOKER, tgtype 23
        m6_fn = get_function_def(m6_clean, 'public.guard_enrollment_tier_required()')
        header = m6_fn.split('AS $function$', 1)[0]
        if 'SECURITY INVOKER' not in header or 'SECURITY DEFINER' in header:
            raise ContractValidationError('ERR_TRIGGER_SECURITY_MODE', 'Migration 6 guard_enrollment_tier_required must be SECURITY INVOKER.')
        m6_trg = get_trigger_def(m6_clean, 'guard_enrollment_tier_required_trg')
        if not re.search(r'BEFORE\s+INSERT\s+OR\s+UPDATE\s+ON\s+public\.enrollments', m6_trg, re.I) or \
           not re.search(r'EXECUTE\s+FUNCTION\s+public\.guard_enrollment_tier_required\(\)', m6_trg, re.I):
            raise ContractValidationError('ERR_TRIGGER_BINDING', 'Migration 6 tier trigger binding or timing wrong.')

        # Producer m7: guard_batch_mentor_mutation is SECURITY DEFINER, tgtype 31
        m7_fn = get_function_def(m7_clean, 'public.guard_batch_mentor_mutation()')
        if 'SECURITY DEFINER' not in m7_fn:
            raise ContractValidationError('ERR_TRIGGER_SECURITY_MODE', 'Migration 7 guard_batch_mentor_mutation must be SECURITY DEFINER.')
        m7_trg = get_trigger_def(m7_clean, 'guard_batch_mentor_mutation_trg')
        if not re.search(r'BEFORE\s+INSERT\s+OR\s+UPDATE\s+OR\s+DELETE\s+ON\s+public\.batch_mentors', m7_trg, re.I) or \
           not re.search(r'EXECUTE\s+FUNCTION\s+public\.guard_batch_mentor_mutation\(\)', m7_trg, re.I):
            raise ContractValidationError('ERR_TRIGGER_BINDING', 'Migration 7 trigger binding or timing wrong.')

        # Consumer checks in m8, m9, m10: exact 4 guard tuples
        required_guards = [
            ('public.users', 'guard_users_role_trg', 'public.guard_users_role()', 23, 'true'),
            ('public.enrollments', 'guard_enrollment_mutation_trg', 'public.guard_enrollment_mutation()', 31, 'true'),
            ('public.enrollments', 'guard_enrollment_tier_required_trg', 'public.guard_enrollment_tier_required()', 23, 'false'),
            ('public.batch_mentors', 'guard_batch_mentor_mutation_trg', 'public.guard_batch_mentor_mutation()', 31, 'true'),
        ]
        for m_label, clean_text in [('m8', m8_clean), ('m9', m9_clean), ('m10', m10_clean)]:
            for rel, tgname, sig, tgtype, is_def in required_guards:
                pat = rf"\(\s*'{re.escape(rel)}'\s*,\s*'{re.escape(tgname)}'\s*,\s*'{re.escape(sig)}'\s*,\s*{tgtype}\s*,\s*{is_def}\s*\)"
                if not re.search(pat, clean_text):
                    raise ContractValidationError('ERR_PREREQ_GUARD_TUPLE', f'{m_label} missing exact prereq guard tuple for {tgname} ({sig}, {tgtype}, {is_def}).')

    @classmethod
    def validate_rpc_receipt_contract(cls, bundle: dict):
        """
        Contract 4:
        - Migration 6 set_enrollment_tier returns jsonb with exactly 5 ordered receipt fields:
          enrollment_id, batch_id, old_tier, new_tier, changed.
        - Verified across both no-op branch (changed=false) and update branch (changed=true).
        - No exception swallowing in the RPC body.
        """
        m6_clean = strip_sql_comments(bundle['m6'])
        m6_rpc_fn = get_function_def(m6_clean, 'public.set_enrollment_tier(p_enrollment_id uuid, p_tier text)')
        if not re.search(r'RETURNS\s+jsonb', m6_rpc_fn):
            raise ContractValidationError('ERR_RPC_RETURNS_JSONB', 'set_enrollment_tier must declare RETURNS jsonb.')

        returns = re.findall(r'RETURN\s+jsonb_build_object\s*\((.*?)\);', m6_rpc_fn, re.S)
        if len(returns) != 2:
            raise ContractValidationError('ERR_RPC_RETURNS_COUNT', f'set_enrollment_tier expected exactly 2 return statements, found {len(returns)}.')

        expected_keys = ["'enrollment_id'", "'batch_id'", "'old_tier'", "'new_tier'", "'changed'"]
        for ret_str in returns:
            args = [re.sub(r'\s+', ' ', x).strip() for x in ret_str.split(',')]
            if len(args) != 10:
                raise ContractValidationError('ERR_RPC_RECEIPT_ARGS_LEN', f'set_enrollment_tier receipt expected exactly 5 key-value pairs (10 args), got {len(args)}.')
            keys = args[::2]
            if keys != expected_keys:
                raise ContractValidationError('ERR_RPC_RECEIPT_KEYS', f'set_enrollment_tier receipt keys {keys} do not match expected {expected_keys}.')

        if not re.search(r"'changed'\s*,\s*false", returns[0]) or not re.search(r"'changed'\s*,\s*true", returns[1]):
            raise ContractValidationError('ERR_RPC_CHANGED_BRANCH', 'set_enrollment_tier changed branch boolean values tampered.')

        if re.search(r'(?i)\bEXCEPTION\s+WHEN\b', m6_rpc_fn):
            raise ContractValidationError('ERR_RPC_EXCEPTION_SWALLOWED', 'set_enrollment_tier must not swallow exceptions.')

    @classmethod
    def validate_scoped_select_and_mentor_helper(cls, bundle: dict):
        """
        Contract 5:
        - Migration 8 creates STABLE SECURITY DEFINER helper public.app_is_assigned_mentor(p_batch_id uuid).
        - Internal identity via auth.uid(), checks batch_mentors joined with users (role = 'mentor') and batch binding.
        - Downstream migrations 9 and 10 precheck app_is_assigned_mentor and enrollments_scoped_select.
        """
        m8_clean = strip_sql_comments(bundle['m8'])
        m9_clean = strip_sql_comments(bundle['m9'])
        m10_clean = strip_sql_comments(bundle['m10'])

        m8_helper = get_function_def(m8_clean, 'public.app_is_assigned_mentor(p_batch_id uuid)')
        if not re.search(r'RETURNS\s+boolean', m8_helper) or 'SECURITY DEFINER' not in m8_helper or 'STABLE' not in m8_helper:
            raise ContractValidationError('ERR_HELPER_DEF', 'Migration 8 app_is_assigned_mentor header must be STABLE SECURITY DEFINER returning boolean.')
        if not re.search(r'WHERE\s+bm\.batch_id\s*=\s*\$1\s+AND\s+bm\.mentor_id\s*=\s*auth\.uid\(\)\s+AND\s+u\.role\s*=\s*\'mentor\'', m8_helper):
            raise ContractValidationError('ERR_HELPER_PREDICATE', 'Migration 8 app_is_assigned_mentor missing batch_id=$1, mentor_id=auth.uid(), or role=mentor predicate.')

        for m_label, clean_text in [('m9', m9_clean), ('m10', m10_clean)]:
            if "to_regprocedure('public.app_is_assigned_mentor(uuid)')" not in clean_text:
                raise ContractValidationError('ERR_DOWNSTREAM_HELPER_PRECHECK', f'{m_label} precheck does not verify app_is_assigned_mentor.')
            if 'enrollments_scoped_select' not in clean_text:
                raise ContractValidationError('ERR_DOWNSTREAM_POLICY_PRECHECK', f'{m_label} precheck does not verify enrollments_scoped_select.')

    @classmethod
    def validate_chat_write_vs_historical_read(cls, bundle: dict):
        """
        Contract 6:
        - Migration 9 & 10 enforce batch equality on peer joins (e2.batch_id = e1.batch_id).
        - Migration 10 app_can_access_chat_room differentiates p_for_write:
          - Write requires status = 'aktif' AND canonical tier ('expert', 'complete', 'bootcamp').
          - Read allows canonical tier even if not active (historical read).
          - NULL tier is excluded from BOTH write and read.
          - Batch isolation enforced on group rooms.
        """
        m9_clean = strip_sql_comments(bundle['m9'])
        m10_clean = strip_sql_comments(bundle['m10']).replace('\r\n', '\n')

        # Chat 9 direct room peer join
        m9_rpc = get_function_def(m9_clean, 'public.get_or_create_direct_chat_room(p_counterpart_id uuid)')
        if not re.search(r'JOIN\s+public\.enrollments\s+e2\s+ON\s+e2\.batch_id\s*=\s*e1\.batch_id', m9_rpc):
            raise ContractValidationError('ERR_CHAT_CROSS_BATCH_JOIN', 'Migration 9 peer contact join missing batch_id equality.')

        # Chat 10 access helper signature
        if not re.search(r'public\.app_can_access_chat_room\s*\(\s*p_room_id\s+uuid\s*,\s*p_for_write\s+boolean\s*\)', m10_clean):
            raise ContractValidationError('ERR_CHAT_HELPER_SIGNATURE', 'Migration 10 missing app_can_access_chat_room with p_for_write boolean.')

        m10_fn = get_function_def(m10_clean, 'public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)')

        # Peer joins in m10 must enforce batch equality in both branches
        peer_joins = re.findall(r'JOIN\s+public\.enrollments\s+e2\s+ON\s+(.*?)\n', m10_fn)
        if len(peer_joins) < 2:
            raise ContractValidationError('ERR_CHAT_PEER_JOINS', f'Migration 10 expected at least 2 peer joins, got {len(peer_joins)}.')
        for pj in peer_joins:
            if 'e2.batch_id = e1.batch_id' not in pj:
                raise ContractValidationError('ERR_CHAT_CROSS_BATCH_JOIN', f'Migration 10 peer join missing batch_id equality: {pj}')

        direct_block = m10_fn.split("v_room_type = 'direct' THEN", 1)[1].split("ELSIF v_room_type = 'group'", 1)[0]
        if 'IF p_for_write THEN' not in direct_block or 'ELSE' not in direct_block:
            raise ContractValidationError('ERR_CHAT_WRITE_ACTIVE_REQUIRED', 'app_can_access_chat_room does not branch on p_for_write.')

        write_part = direct_block.split('IF p_for_write THEN', 1)[1].split('ELSE', 1)[0]
        read_part = direct_block.split('IF p_for_write THEN', 1)[1].split('ELSE', 1)[1]

        if not re.search(r"status\s*=\s*'aktif'", write_part):
            raise ContractValidationError('ERR_CHAT_WRITE_ACTIVE_REQUIRED', 'Chat write branch does not enforce active status.')
        if not re.search(r"tier\s+IN\s*\(\s*'expert'\s*,\s*'complete'\s*,\s*'bootcamp'\s*\)", write_part):
            raise ContractValidationError('ERR_CHAT_TIER_REQUIRED', 'Chat write branch does not enforce canonical tiers.')

        if not re.search(r"tier\s+IN\s*\(\s*'expert'\s*,\s*'complete'\s*,\s*'bootcamp'\s*\)", read_part):
            raise ContractValidationError('ERR_CHAT_HISTORICAL_TIER_REQUIRED', 'Chat historical read branch does not require canonical tiers.')
        if re.search(r"e1\.status\s*=\s*'aktif'", read_part):
            raise ContractValidationError('ERR_CHAT_HISTORICAL_READ_COLLAPSED', 'Chat read branch incorrectly restricts historical reads to active status.')

        # Group room batch isolation
        group_block = m10_fn.split("ELSIF v_room_type = 'group'", 1)[1].split("ELSE", 1)[0]
        if 'v_batch_id IS NULL' not in group_block or 'batch_id = v_batch_id' not in group_block:
            raise ContractValidationError('ERR_CHAT_BATCH_ISOLATION', 'Chat group room does not enforce batch_id isolation.')

    @classmethod
    def validate_certificate_decoupling(cls, bundle: dict):
        """
        Contract 7:
        - Migration 11 is an independent cohort from 5..10.
        - Does NOT require tier column, tier guard, read isolation, or chat migrations.
        - References enrollments via FK certificates.enrollment_id -> enrollments.id.
        - Common helper: app_is_admin() and users role guard.
        """
        m11_clean = strip_sql_comments(bundle['m11'])

        if re.search(r"attname\s*=\s*'tier'", m11_clean):
            raise ContractValidationError('ERR_CERTIFICATE_DECOUPLING', 'Migration 11 illegally requires tier column from migration 6.')
        if 'guard_enrollment_tier_required' in m11_clean:
            raise ContractValidationError('ERR_CERTIFICATE_DECOUPLING', 'Migration 11 illegally references guard_enrollment_tier_required.')
        if 'enrollments_scoped_select' in m11_clean or 'app_is_assigned_mentor' in m11_clean:
            raise ContractValidationError('ERR_CERTIFICATE_DECOUPLING', 'Migration 11 illegally references read isolation from migration 8.')

        if "confrelid = to_regclass('public.enrollments')" not in m11_clean:
            raise ContractValidationError('ERR_CERTIFICATE_FK_CONTRACT', 'Migration 11 missing foreign key precheck to enrollments table.')
        if "to_regprocedure('public.app_is_admin()')" not in m11_clean:
            raise ContractValidationError('ERR_CERTIFICATE_ADMIN_HELPER', 'Migration 11 missing app_is_admin prerequisite.')

    @classmethod
    def validate_rollout_graph_semantics(cls, bundle: dict):
        """
        Contract 8:
        Rollout dependency semantics:
        - 5 -> 6 (Phase 4B-0 -> Phase 4B-1)
        - 7 is independent target (batch_mentors only requires phase 3)
        - 5 + 6 + 7 -> 8 (requires 5 mutation guard, 6 tier column & guard, 7 batch_mentor guard)
        - 8 -> 9 (requires 8 read isolation & assigned_mentor helper)
        - 9 -> 10 (requires 9 membership guard & chat tables)
        - 11 is independent cohort from 5..10 (only phase 3 + FK to enrollments)
        """
        m6 = bundle['m6']
        m7 = bundle['m7']
        m8 = bundle['m8']
        m9 = bundle['m9']
        m10 = bundle['m10']
        m11 = bundle['m11']

        # 6 requires 5
        if 'guard_enrollment_mutation_trg' not in m6:
            raise ContractValidationError('ERR_GRAPH_DEPENDENCY', 'Migration 6 does not depend on migration 5.')

        # 7 does not require 5 or 6
        if 'guard_enrollment_mutation' in m7 or "attname = 'tier'" in m7:
            raise ContractValidationError('ERR_GRAPH_DEPENDENCY', 'Migration 7 incorrectly depends on migration 5 or 6.')

        # 8 requires 5, 6, 7
        if 'guard_enrollment_mutation_trg' not in m8 or "attname = 'tier'" not in m8 or 'guard_batch_mentor_mutation_trg' not in m8:
            raise ContractValidationError('ERR_GRAPH_DEPENDENCY', 'Migration 8 does not depend on 5, 6, and 7.')

        # 9 requires 8
        if 'enrollments_scoped_select' not in m9 or 'app_is_assigned_mentor' not in m9:
            raise ContractValidationError('ERR_GRAPH_DEPENDENCY', 'Migration 9 does not depend on migration 8.')

        # 10 requires 9
        if 'guard_chat_participant_immutable_identity' not in m10 or 'get_or_create_direct_chat_room' not in m10:
            raise ContractValidationError('ERR_GRAPH_DEPENDENCY', 'Migration 10 does not depend on migration 9.')

        # 11 does not require 5..10
        if any(term in m11 for term in ['guard_enrollment_mutation', "attname = 'tier'", 'guard_batch_mentor_mutation', 'enrollments_scoped_select', 'app_can_access_chat_room']):
            raise ContractValidationError('ERR_GRAPH_DEPENDENCY', 'Migration 11 incorrectly depends on migrations 5 through 10.')

    @classmethod
    def validate_source_bundle(cls, bundle: dict):
        """Execute all contract validations across the bundle."""
        cls.validate_canonical_tiers_and_null_preservation(bundle)
        cls.validate_mutation_policies_and_select_lifecycle(bundle)
        cls.validate_trigger_signatures_and_modes(bundle)
        cls.validate_rpc_receipt_contract(bundle)
        cls.validate_scoped_select_and_mentor_helper(bundle)
        cls.validate_chat_write_vs_historical_read(bundle)
        cls.validate_certificate_decoupling(bundle)
        cls.validate_rollout_graph_semantics(bundle)


class EnrollmentTierDownstreamIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bundle = DownstreamSourceBundleValidator.load_baseline_bundle()

    def test_01_baseline_source_bundle_passes_all_contracts(self):
        """Verify the current repository baseline passes all cross-artifact bridge contracts."""
        DownstreamSourceBundleValidator.validate_source_bundle(self.bundle)

    def test_02_harmless_whitespace_and_inline_comments_pass(self):
        """
        Verify that harmless comments between tokens and formatting variations do not fail structural contracts.
        Positive control: proves checks are structural and not brittle whole-string comparisons.
        """
        bundle = copy.deepcopy(self.bundle)
        # Inject harmless comment between tokens in migration 6 CHECK constraint
        bundle['m6'] = "-- junior is video-only; not a new enrollment tier\n" + bundle['m6'].replace(
            "CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'))",
            "CHECK (\n    /* allowed tiers */ tier IS NULL\n    OR tier IN ('expert', -- top\n 'complete', 'bootcamp')\n  )"
        )
        # Inject comments into migration 8
        bundle['m8'] = "-- Harmless comment in m8\n" + bundle['m8']
        # Inject comments into migration 10
        bundle['m10'] = "/* Harmless block comment */\n" + bundle['m10']

        DownstreamSourceBundleValidator.validate_source_bundle(bundle)

    def test_03_mutant_canonical_tier_violations_rejected(self):
        """Verify that mutations weakening canonical tiers or adding junior are rejected."""
        # Mutant 1: junior tier added to CHECK constraint in migration 6
        b1 = copy.deepcopy(self.bundle)
        anchor1 = "CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'))"
        self.assertIn(anchor1, b1['m6'])
        b1['m6'] = b1['m6'].replace(anchor1, "CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp', 'junior'))", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_canonical_tiers_and_null_preservation(b1)
        self.assertIn(ctx.exception.code, ('ERR_CANONICAL_TIERS', 'ERR_JUNIOR_TIER_FORBIDDEN'))

        # Mutant 2: default added to tier column in migration 6
        b2 = copy.deepcopy(self.bundle)
        anchor2 = "ALTER TABLE public.enrollments ADD COLUMN tier text;"
        self.assertIn(anchor2, b2['m6'])
        b2['m6'] = b2['m6'].replace(anchor2, "ALTER TABLE public.enrollments ADD COLUMN tier text DEFAULT 'bootcamp';", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_canonical_tiers_and_null_preservation(b2)
        self.assertEqual(ctx.exception.code, 'ERR_TIER_NO_DEFAULT')

        # Mutant 3: chat 9 allows junior or omits canonical tier check
        b3 = copy.deepcopy(self.bundle)
        anchor3 = "e1.tier IN ('expert', 'complete', 'bootcamp')"
        self.assertIn(anchor3, b3['m9'])
        b3['m9'] = b3['m9'].replace(anchor3, "e1.tier IN ('expert', 'complete', 'bootcamp', 'junior')", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_canonical_tiers_and_null_preservation(b3)
        self.assertEqual(ctx.exception.code, 'ERR_CHAT_CANONICAL_TIERS')

        # Mutant 4: chat 9 NULL-tier bypass
        b4 = copy.deepcopy(self.bundle)
        self.assertIn(anchor3, b4['m9'])
        b4['m9'] = b4['m9'].replace(anchor3, "(e1.tier IN ('expert', 'complete', 'bootcamp') OR e1.tier IS NULL)", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_canonical_tiers_and_null_preservation(b4)
        self.assertEqual(ctx.exception.code, 'ERR_CHAT_TIER_NULL_BYPASS')

        # Mutant 5: tier guard disabled conjunct in m6
        b5 = copy.deepcopy(self.bundle)
        anchor5 = "TG_OP = 'INSERT' AND NEW.tier IS NULL"
        self.assertIn(anchor5, b5['m6'])
        b5['m6'] = b5['m6'].replace(anchor5, "TG_OP = 'INSERT' AND NEW.tier IS NULL AND false", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_canonical_tiers_and_null_preservation(b5)
        self.assertEqual(ctx.exception.code, 'ERR_TIER_GUARD_NULL_INSERT')

    def test_04_mutant_mutation_policy_and_select_lifecycle_rejected(self):
        """Verify that tampering with mutation policies or premature SELECT replacement is rejected."""
        # Mutant 1: m5 admin insert policy changed to true
        b1 = copy.deepcopy(self.bundle)
        anchor1 = "WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());"
        self.assertIn(anchor1, b1['m5'])
        b1['m5'] = b1['m5'].replace(anchor1, "WITH CHECK (true);", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_mutation_policies_and_select_lifecycle(b1)
        self.assertEqual(ctx.exception.code, 'ERR_MUTATION_POLICY_GUARD')

        # Mutant 2: migration 5 prematurely drops SELECT policy
        b2 = copy.deepcopy(self.bundle)
        b2['m5'] = b2['m5'] + '\nDROP POLICY "Allow select for authenticated users" ON public.enrollments;'
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_mutation_policies_and_select_lifecycle(b2)
        self.assertEqual(ctx.exception.code, 'ERR_SELECT_LIFECYCLE_DRIFT')

        # Mutant 3: migration 8 scoped SELECT replaced with true
        b3 = copy.deepcopy(self.bundle)
        anchor3 = "user_id = auth.uid() OR public.app_is_admin() OR public.app_is_assigned_mentor(batch_id)"
        self.assertIn(anchor3, b3['m8'])
        b3['m8'] = b3['m8'].replace(anchor3, "true OR public.app_is_admin() OR public.app_is_assigned_mentor(batch_id)", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_mutation_policies_and_select_lifecycle(b3)
        self.assertEqual(ctx.exception.code, 'ERR_SCOPED_SELECT_TRUE')

    def test_05_mutant_trigger_signatures_and_modes_rejected(self):
        """Verify that altering trigger security modes (INVOKER vs DEFINER), bindings, or tgtypes is rejected."""
        # Mutant 1: m5 trigger invokes wrong function
        b1 = copy.deepcopy(self.bundle)
        anchor1 = "FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_mutation();"
        self.assertIn(anchor1, b1['m5'])
        b1['m5'] = b1['m5'].replace(anchor1, "FOR EACH ROW EXECUTE FUNCTION public.guard_users_role();", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_trigger_signatures_and_modes(b1)
        self.assertEqual(ctx.exception.code, 'ERR_TRIGGER_BINDING')

        # Mutant 2: m6 tier helper binding switched to wrong function
        b2 = copy.deepcopy(self.bundle)
        anchor2 = "FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_tier_required();"
        self.assertIn(anchor2, b2['m6'])
        b2['m6'] = b2['m6'].replace(anchor2, "FOR EACH ROW EXECUTE FUNCTION public.guard_users_role();", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_trigger_signatures_and_modes(b2)
        self.assertEqual(ctx.exception.code, 'ERR_TRIGGER_BINDING')

        # Mutant 3: consumer guard signature wrong in m8
        b3 = copy.deepcopy(self.bundle)
        anchor3 = "'guard_enrollment_tier_required_trg', 'public.guard_enrollment_tier_required()', 23, false"
        self.assertIn(anchor3, b3['m8'])
        b3['m8'] = b3['m8'].replace(anchor3, "'guard_enrollment_tier_required_trg', 'public.guard_users_role()', 23, false", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_trigger_signatures_and_modes(b3)
        self.assertEqual(ctx.exception.code, 'ERR_PREREQ_GUARD_TUPLE')

        # Mutant 4: migration 10 prerequisite guard bits wrong (31 instead of 23)
        b4 = copy.deepcopy(self.bundle)
        self.assertIn(anchor3, b4['m10'])
        b4['m10'] = b4['m10'].replace(anchor3, "'guard_enrollment_tier_required_trg', 'public.guard_enrollment_tier_required()', 31, false", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_trigger_signatures_and_modes(b4)
        self.assertEqual(ctx.exception.code, 'ERR_PREREQ_GUARD_TUPLE')

    def test_06_mutant_rpc_receipt_alterations_rejected(self):
        """Verify that changing set_enrollment_tier RPC return fields is rejected."""
        # Mutant 1: extra attribute in receipt
        b1 = copy.deepcopy(self.bundle)
        anchor1 = "'changed', true);"
        self.assertIn(anchor1, b1['m6'])
        b1['m6'] = b1['m6'].replace(anchor1, "'changed', true, 'extra', true);", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_rpc_receipt_contract(b1)
        self.assertIn(ctx.exception.code, ('ERR_RPC_RECEIPT_ARGS_LEN', 'ERR_RPC_RECEIPT_KEYS'))

        # Mutant 2: RPC one changed branch renamed
        b2 = copy.deepcopy(self.bundle)
        self.assertIn(anchor1, b2['m6'])
        b2['m6'] = b2['m6'].replace(anchor1, "'state', true);", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_rpc_receipt_contract(b2)
        self.assertIn(ctx.exception.code, ('ERR_RPC_RECEIPT_KEYS', 'ERR_RPC_CHANGED_BRANCH'))

    def test_07_mutant_scoped_select_and_mentor_helper_rejected(self):
        """Verify that tampering with app_is_assigned_mentor definition or consumer prechecks is rejected."""
        # Mutant 1: assigned helper omits batch binding
        b1 = copy.deepcopy(self.bundle)
        anchor1 = "WHERE bm.batch_id = $1 AND bm.mentor_id = auth.uid()"
        self.assertIn(anchor1, b1['m8'])
        b1['m8'] = b1['m8'].replace(anchor1, "WHERE true AND bm.mentor_id = auth.uid()", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_scoped_select_and_mentor_helper(b1)
        self.assertEqual(ctx.exception.code, 'ERR_HELPER_PREDICATE')

        # Mutant 2: assigned helper wrong current role
        b2 = copy.deepcopy(self.bundle)
        anchor2 = "AND u.role = 'mentor'"
        self.assertIn(anchor2, b2['m8'])
        b2['m8'] = b2['m8'].replace(anchor2, "AND u.role = 'siswa'", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_scoped_select_and_mentor_helper(b2)
        self.assertEqual(ctx.exception.code, 'ERR_HELPER_PREDICATE')

    def test_08_mutant_chat_write_vs_historical_read_and_joins_rejected(self):
        """Verify that collapsing chat active write vs historical read rules or joins is rejected."""
        # Mutant 1: chat 9 cross-batch peer join
        b1 = copy.deepcopy(self.bundle)
        anchor1 = "JOIN public.enrollments e2 ON e2.batch_id = e1.batch_id"
        self.assertIn(anchor1, b1['m9'])
        b1['m9'] = b1['m9'].replace(anchor1, "JOIN public.enrollments e2 ON true", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_chat_write_vs_historical_read(b1)
        self.assertEqual(ctx.exception.code, 'ERR_CHAT_CROSS_BATCH_JOIN')

        # Mutant 2: chat 10 cross-batch peer join
        b2 = copy.deepcopy(self.bundle)
        self.assertIn(anchor1, b2['m10'])
        b2['m10'] = b2['m10'].replace(anchor1, "JOIN public.enrollments e2 ON true", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_chat_write_vs_historical_read(b2)
        self.assertEqual(ctx.exception.code, 'ERR_CHAT_CROSS_BATCH_JOIN')

    def test_09_mutant_certificate_decoupling_violations_rejected(self):
        """Verify that introducing false tier dependencies into certificate migration 11 is rejected."""
        # Mutant 1: migration 11 erroneously adds tier column precheck
        b1 = copy.deepcopy(self.bundle)
        b1['m11'] = b1['m11'] + "\n-- precheck\nIF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attname = 'tier') THEN RAISE EXCEPTION 'fail'; END IF;"
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_certificate_decoupling(b1)
        self.assertEqual(ctx.exception.code, 'ERR_CERTIFICATE_DECOUPLING')

        # Mutant 2: migration 11 removes foreign key check to enrollments
        b2 = copy.deepcopy(self.bundle)
        anchor2 = "confrelid = to_regclass('public.enrollments')"
        self.assertIn(anchor2, b2['m11'])
        b2['m11'] = b2['m11'].replace(anchor2, "confrelid = to_regclass('public.users')", 1)
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_certificate_decoupling(b2)
        self.assertEqual(ctx.exception.code, 'ERR_CERTIFICATE_FK_CONTRACT')

    def test_10_rollout_graph_and_test_pin_cohort_distinction(self):
        """Verify that rollout dependency semantics and test pin cohorts remain distinct."""
        DownstreamSourceBundleValidator.validate_rollout_graph_semantics(self.bundle)

        # Mutant: 7 made to depend on 6
        b1 = copy.deepcopy(self.bundle)
        b1['m7'] = b1['m7'] + "\n-- check tier\nIF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attname = 'tier') THEN RAISE EXCEPTION 'x'; END IF;"
        with self.assertRaises(ContractValidationError) as ctx:
            DownstreamSourceBundleValidator.validate_rollout_graph_semantics(b1)
        self.assertEqual(ctx.exception.code, 'ERR_GRAPH_DEPENDENCY')


if __name__ == '__main__':
    unittest.main(verbosity=2)
