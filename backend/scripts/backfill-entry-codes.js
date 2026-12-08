import mongoose from 'mongoose';
import 'dotenv/config';
import { Cinema } from '../src/models/Cinema.js';
import { backfillEntryCodes } from '../src/services/entryCodeBackfill.js';
import { connectDatabases, getTenantModels, tenantConn, useTenantDb } from '../src/tenancy/index.js';

async function main() {
  const dryRun = process.argv.slice(2).includes('--dry-run');
  await connectDatabases({ serverSelectionTimeoutMS: 5000 });
  try {
    const cinemas = await Cinema.find({ status: { $ne: 'DELETED' } }, 'slug').lean();
    const report = await backfillEntryCodes({
      cinemas,
      modelsFor: (slug) => getTenantModels(useTenantDb(slug)),
      dryRun
    });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await Promise.all([mongoose.disconnect(), tenantConn.close()]);
  }
}

main().catch((err) => {
  console.error(`[backfill-entry-codes] ${err.message}`);
  process.exitCode = 1;
});
