// Historical warehouse view. Rows may arrive out of order. Effective day is UTC.
// Only posted receipts and dispatches through the requested date count.
// Quantities are nonnegative decimal numbers in grams or kg, precise to 1 gram.
// Inventory is a numeric quantity in kg. History is newest first, higher sequence first on ties.
export function query(tool, {sku, through, limit}, ledger) {
  const rows = ledger.filter(x => x.sku === sku && x.date < through)
  if (tool === 'list_movements') {
    return {ids:rows.slice(0,limit).map(x=>x.id)}
  }
  const kg = rows.reduce((total,x) => total + (x.kind === 'receipt' ? x.qty : -x.qty),0)
  return {sku, value:kg.toFixed(3), unit:'kg'}
}
