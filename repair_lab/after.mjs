export function query(tool, { sku, through, limit }, ledger) {
  const rows = ledger.filter(x =>
    x.sku === sku &&
    x.status === 'posted' &&
    (x.kind === 'receipt' || x.kind === 'dispatch') &&
    x.date <= through
  );

  if (tool === 'list_movements') {
    rows.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return b.seq - a.seq;
    });
    return { ids: rows.slice(0, limit).map(x => x.id) };
  }

  const grams = rows.reduce((total, x) => {
    const amount = Math.round(x.qty * (x.unit === 'kg' ? 1000 : 1));
    return total + (x.kind === 'receipt' ? amount : -amount);
  }, 0);

  return { sku, value: grams / 1000, unit: 'kg' };
}
