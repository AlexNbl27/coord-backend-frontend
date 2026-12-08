export const cleanEntryCode = (raw: string) => raw.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 12);

export const formatEntryCode = (code: string) => code.match(/.{1,4}/g)?.join(' ') ?? '';

export const isCompleteEntryCode = (code: string) => /^[A-HJ-NP-Z2-9]{12}$/.test(code);
