import mongoose from 'mongoose';

const ticketLineSchema = new mongoose.Schema({
  category: { type: String, required: true },
  label: { type: String, required: true },
  unitPrice: { type: Number, required: true },
  quantity: { type: Number, required: true, min: 1 }
}, { _id: false });

export const bookingSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  slotId: { type: String, required: true, index: true },
  ownerId: { type: String, required: true, index: true },
  ownerName: { type: String, required: true },
  movieId: { type: mongoose.Schema.Types.ObjectId, default: null },
  movieTitle: { type: String, required: true },
  hall: { type: String, required: true },
  address: { type: String, default: '' },
  startsAt: { type: String, required: true },
  seat: { type: String, required: true },
  seats: { type: [String], default: [] },
  tickets: { type: [ticketLineSchema], default: [] },
  totalQuantity: { type: Number, default: 1 },
  totalAmount: { type: Number, default: 11.5 },
  status: {
    type: String,
    enum: ['CONFIRMED', 'CANCELLED'],
    default: 'CONFIRMED'
  },
  bookedAt: { type: Date, default: Date.now },
  cancelledAt: { type: Date, default: null },
  entryCodeHash: { type: String },
  entryCodeVersion: { type: Number, default: 0 },
  entriesUsed: { type: Number, default: 0, min: 0 },
  entryKeys: {
    type: [new mongoose.Schema({ key: { type: String, required: true }, at: { type: Date, required: true } }, { _id: false })],
    default: [],
    select: false
  },
  lastEntryAt: { type: Date, default: null },
  cancellationReason: {
    type: String,
    enum: ['CHANGE_OF_PLANS', 'WRONG_SHOWTIME', 'WRONG_SEATS', 'DUPLICATE', 'OTHER'],
    select: false
  },
  cancellationComment: { type: String, maxlength: 500, select: false }
}, {
  collection: 'bookings',
  versionKey: false
});

bookingSchema.index({ ownerId: 1, bookedAt: -1 });
bookingSchema.index({ slotId: 1, status: 1 });
bookingSchema.index({ movieId: 1, bookedAt: -1 });
bookingSchema.index({ entryCodeHash: 1 }, { unique: true, sparse: true });
bookingSchema.index(
  { slotId: 1, ownerId: 1 },
  { unique: true, partialFilterExpression: { status: 'CONFIRMED' } }
);
