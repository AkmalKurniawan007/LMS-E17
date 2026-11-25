import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';

// Read .env.local
const envContent = fs.readFileSync('.env.local', 'utf-8');
const envVars = {};
envContent.split('\n').forEach(line => {
  const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
  if (match) {
    let key = match[1];
    let value = match[2] || '';
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    envVars[key] = value.trim();
  }
});

const supabaseUrl = envVars['NEXT_PUBLIC_SUPABASE_URL'];
const serviceKey = envVars['SUPABASE_SERVICE_ROLE_KEY'];
const anonKey = envVars['NEXT_PUBLIC_SUPABASE_ANON_KEY'];

const sbAdmin = createClient(supabaseUrl, serviceKey);
const sbAnon = createClient(supabaseUrl, anonKey);

const report = {
  timestamp: new Date().toISOString(),
  tableAudits: {},
  rpcAudits: {},
  storageAudits: {},
  businessLogicAudits: {},
  criticalIssues: [],
  warnings: [],
  workingFeatures: []
};

async function auditTables() {
  console.log('--- 1. AUDITING DATABASE TABLES ---');
  const tables = [
    'marketing_programs',
    'marketing_program_tiers',
    'marketing_program_curriculum',
    'marketing_leads',
    'checkout_orders',
    'payment_accounts',
    'video_access',
    'marketing_page_views',
    'users',
    'programs',
    'batches',
    'enrollments'
  ];

  for (const table of tables) {
    try {
      const { data, count, error } = await sbAdmin
        .from(table)
        .select('*', { count: 'exact', head: false })
        .limit(2);

      if (error) {
        report.tableAudits[table] = { status: 'ERROR', error: error.message };
        report.criticalIssues.push(`Tabel ${table}: Query gagal dengan error: ${error.message}`);
      } else {
        report.tableAudits[table] = {
          status: 'OK',
          rowCount: count,
          sampleCols: data && data[0] ? Object.keys(data[0]) : []
        };
        report.workingFeatures.push(`Tabel ${table} aktif dan dapat diakses (Total ${count} baris).`);
      }
    } catch (e) {
      report.tableAudits[table] = { status: 'EXCEPTION', error: e.message };
      report.criticalIssues.push(`Tabel ${table}: Exception ${e.message}`);
    }
  }
}

async function auditRPCs() {
  console.log('--- 2. AUDITING RPC FUNCTIONS ---');
  const rpcs = [
    { name: 'confirm_checkout_order', params: { p_order_id: '00000000-0000-0000-0000-000000000000', p_admin_id: '00000000-0000-0000-0000-000000000000' } },
    { name: 'create_checkout_order', params: { p_user_id: null, p_program_id: '00000000-0000-0000-0000-000000000000', p_amount: 1000, p_tier: 'junior', p_guest_name: 'Test', p_guest_email: 'test@example.com', p_guest_phone: '08123456789' } },
    { name: 'attach_payment_proof', params: { p_order_id: '00000000-0000-0000-0000-000000000000', p_path: 'test.jpg' } },
    { name: 'ensure_marketing_profile', params: {} },
    { name: 'sync_curriculum_lms_and_marketing', params: { p_marketing_program_id: '00000000-0000-0000-0000-000000000000', p_direction: 'pull_from_lms' } }
  ];

  for (const rpc of rpcs) {
    try {
      const { data, error } = await sbAdmin.rpc(rpc.name, rpc.params);
      if (error) {
        if (error.code === 'PGRST202') {
          report.rpcAudits[rpc.name] = { status: 'NOT_FOUND', error: error.message };
          report.warnings.push(`RPC Function ${rpc.name} belum terpasang di database (PGRST202).`);
        } else {
          // Function exists, but errored due to dummy uuid params (which is normal!)
          report.rpcAudits[rpc.name] = { status: 'EXISTS', code: error.code, message: error.message };
          report.workingFeatures.push(`RPC Function ${rpc.name} terpasang di database.`);
        }
      } else {
        report.rpcAudits[rpc.name] = { status: 'SUCCESS', result: data };
        report.workingFeatures.push(`RPC Function ${rpc.name} sukses dieksekusi.`);
      }
    } catch (e) {
      report.rpcAudits[rpc.name] = { status: 'EXCEPTION', error: e.message };
    }
  }
}

async function auditStorage() {
  console.log('--- 3. AUDITING STORAGE BUCKETS ---');
  try {
    const { data: buckets, error } = await sbAdmin.storage.listBuckets();
    if (error) {
      report.storageAudits['buckets'] = { status: 'ERROR', error: error.message };
      report.criticalIssues.push(`Storage listBuckets error: ${error.message}`);
    } else {
      const bucketNames = (buckets || []).map(b => b.name);
      report.storageAudits['buckets'] = bucketNames;
      const required = ['payment_proofs', 'avatars', 'assignments'];
      required.forEach(b => {
        if (bucketNames.includes(b)) {
          report.workingFeatures.push(`Storage Bucket '${b}' tersedia.`);
        } else {
          report.warnings.push(`Storage Bucket '${b}' TIDAK DITEMUKAN. Upload bukti bayar mungkin gagal jika bucket ini belum dibuat!`);
        }
      });
    }
  } catch (e) {
    report.storageAudits['buckets'] = { status: 'EXCEPTION', error: e.message };
  }
}

async function auditBusinessFlows() {
  console.log('--- 4. AUDITING BUSINESS FLOWS & DATA INTEGRITY ---');

  // Test 4.1: Marketing Programs & Tiers linkage
  const { data: programs } = await sbAdmin.from('marketing_programs').select('*, tiers:marketing_program_tiers(*)');
  if (!programs || programs.length === 0) {
    report.warnings.push('Belum ada program di tabel marketing_programs.');
  } else {
    report.workingFeatures.push(`Ditemukan ${programs.length} program marketing.`);
    programs.forEach(p => {
      if (!p.lms_program_id) {
        report.warnings.push(`Program marketing "${p.name}" (slug: ${p.slug}) BELUM dipetakan ke LMS (lms_program_id NULL). Pembelian paket Bootcamp tidak bisa otomatis enroll batch!`);
      } else {
        report.workingFeatures.push(`Program "${p.name}" terhubung ke LMS Program ID: ${p.lms_program_id}`);
      }
      const tierTypes = (p.tiers || []).map(t => t.tier_type);
      if (!tierTypes.includes('junior') && !tierTypes.includes('complete') && !tierTypes.includes('bootcamp')) {
        report.warnings.push(`Program "${p.name}" tidak memiliki paket harga standar (junior/expert/bootcamp).`);
      }
    });
  }

  // Test 4.2: Payment Accounts
  const { data: payAccounts } = await sbAdmin.from('payment_accounts').select('*').eq('is_active', true);
  if (!payAccounts || payAccounts.length === 0) {
    report.criticalIssues.push('TIDAK ADA Akun Pembayaran (payment_accounts) yang aktif! Checkout user akan gagal menampilkan rekening transfer.');
  } else {
    report.workingFeatures.push(`Ditemukan ${payAccounts.length} akun pembayaran aktif (${payAccounts.map(a => `${a.provider_name} - ${a.account_number}`).join(', ')}).`);
  }

  // Test 4.3: Checkout Orders status & enum checks
  const { data: recentOrders } = await sbAdmin
    .from('checkout_orders')
    .select('id, status, user_id, lead_id, access_granted, payment_proof_url, created_at')
    .order('created_at', { ascending: false })
    .limit(5);

  report.businessLogicAudits['recentOrders'] = recentOrders || [];

  // Test 4.4: Check Video Access records
  const { data: videoAccs } = await sbAdmin.from('video_access').select('*').limit(5);
  report.businessLogicAudits['sampleVideoAccess'] = videoAccs || [];

  // Test 4.5: Check Lead CRM view
  try {
    const { data: leadsCrm, error: crmErr } = await sbAdmin.from('marketing_leads_crm').select('*').limit(1);
    if (crmErr) {
      report.warnings.push(`View 'marketing_leads_crm' belum dibuat di database (${crmErr.message}). Menu Leads CRM mungkin menggunakan fallback manual.`);
    } else {
      report.workingFeatures.push("View 'marketing_leads_crm' aktif dan siap dipakai CRM.");
    }
  } catch (e) {
    report.warnings.push(`View 'marketing_leads_crm' error: ${e.message}`);
  }

  // Test 4.6: Marketing Page Views
  const { count: viewCount } = await sbAdmin.from('marketing_page_views').select('*', { count: 'exact', head: true });
  report.workingFeatures.push(`Tabel tracking pengunjung marketing_page_views mencatat ${viewCount || 0} page views.`);
}

async function run() {
  await auditTables();
  await auditRPCs();
  await auditStorage();
  await auditBusinessFlows();

  console.log('\n========================================');
  console.log('AUDIT REPORT SUMMARY:');
  console.log('========================================');
  console.log('Working Features Count:', report.workingFeatures.length);
  console.log('Warnings Count:', report.warnings.length);
  console.log('Critical Issues Count:', report.criticalIssues.length);
  console.log('\nCRITICAL ISSUES:');
  console.log(report.criticalIssues);
  console.log('\nWARNINGS:');
  console.log(report.warnings);

  fs.writeFileSync('audit_marketing_live_report.json', JSON.stringify(report, null, 2));
  console.log('\nSaved full report to audit_marketing_live_report.json');
}

run();
