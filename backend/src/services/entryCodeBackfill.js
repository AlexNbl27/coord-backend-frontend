import { isValidSlug } from '../tenancy/index.js';
import { entryCodeHashFor } from './entryCodeService.js';

const BATCH_SIZE = 500;

export async function backfillEntryCodes({ cinemas, modelsFor, dryRun = false, batchSize = BATCH_SIZE }) {
  const report = { dryRun, cinemas: {}, missing: 0, updated: 0 };
  for (const { slug } of cinemas) {
    if (!isValidSlug(slug)) continue;
    const { Booking } = modelsFor(slug);
    const legacy = await Booking.find({ entryCodeHash: { $exists: false } }, { _id: 1, entryCodeVersion: 1 }).lean();
    let updated = 0;
    if (!dryRun) {
      for (let i = 0; i < legacy.length; i += batchSize) {
        const ops = legacy.slice(i, i + batchSize).map((booking) => {
          const version = booking.entryCodeVersion || 0;
          return {
            updateOne: {
              filter: { _id: booking._id, entryCodeHash: { $exists: false } },
              update: { $set: { entryCodeHash: entryCodeHashFor(String(booking._id), version), entryCodeVersion: version } }
            }
          };
        });
        const result = await Booking.bulkWrite(ops, { ordered: false });
        updated += result.modifiedCount ?? 0;
      }
    }
    report.cinemas[slug] = { missing: legacy.length, updated };
    report.missing += legacy.length;
    report.updated += updated;
  }
  return report;
}
