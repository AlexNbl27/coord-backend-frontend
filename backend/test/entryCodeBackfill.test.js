import assert from 'node:assert/strict';
import test from 'node:test';
import { backfillEntryCodes } from '../src/services/entryCodeBackfill.js';
import { entryCodeHashFor } from '../src/services/entryCodeService.js';

function memoryBookings(docs) {
  return {
    docs,
    writes: 0,
    find(filter) {
      return {
        lean: async () => docs
          .filter((d) => (filter.entryCodeHash?.$exists === false ? d.entryCodeHash === undefined : true))
          .map(({ _id, entryCodeVersion }) => ({ _id, entryCodeVersion }))
      };
    },
    async bulkWrite(ops) {
      this.writes += 1;
      let modifiedCount = 0;
      for (const { updateOne } of ops) {
        const doc = docs.find((d) => d._id === updateOne.filter._id && d.entryCodeHash === undefined);
        if (doc) {
          Object.assign(doc, updateOne.update.$set);
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    }
  };
}

test('backfill gives a lookup hash to every legacy booking, cancelled ones included, and keeps existing codes', async () => {
  const lumiere = memoryBookings([
    { _id: 'b-1', status: 'CONFIRMED' },
    { _id: 'b-2', status: 'CANCELLED' },
    { _id: 'b-3', status: 'CONFIRMED', entryCodeHash: 'already-set', entryCodeVersion: 0 }
  ]);
  const rex = memoryBookings([{ _id: 'b-4', status: 'CONFIRMED' }]);
  const models = { lumiere, rex };

  const report = await backfillEntryCodes({
    cinemas: [{ slug: 'lumiere' }, { slug: 'rex' }, { slug: 'Bad Slug' }],
    modelsFor: (slug) => ({ Booking: models[slug] }),
    batchSize: 1
  });

  assert.deepEqual(report, { dryRun: false, cinemas: { lumiere: { missing: 2, updated: 2 }, rex: { missing: 1, updated: 1 } }, missing: 3, updated: 3 });
  assert.equal(lumiere.docs[0].entryCodeHash, entryCodeHashFor('b-1', 0));
  assert.equal(lumiere.docs[1].entryCodeHash, entryCodeHashFor('b-2', 0));
  assert.equal(lumiere.docs[2].entryCodeHash, 'already-set');
  assert.equal(lumiere.writes, 2, 'one bulkWrite per batch');

  const again = await backfillEntryCodes({ cinemas: [{ slug: 'lumiere' }], modelsFor: () => ({ Booking: lumiere }) });
  assert.equal(again.updated, 0, 'running twice changes nothing');
});

test('backfill --dry-run counts without writing', async () => {
  const lumiere = memoryBookings([{ _id: 'b-1', status: 'CONFIRMED' }]);
  const report = await backfillEntryCodes({ cinemas: [{ slug: 'lumiere' }], modelsFor: () => ({ Booking: lumiere }), dryRun: true });
  assert.deepEqual(report.cinemas.lumiere, { missing: 1, updated: 0 });
  assert.equal(lumiere.writes, 0);
  assert.equal(lumiere.docs[0].entryCodeHash, undefined);
});
