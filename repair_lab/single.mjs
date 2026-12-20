function utcDay(date) {
  return new Date(date).toISOString().slice(0, 10)
}

export function query(tool, {sku, through, limit}, ledger) {
  const cutoff = utcDay(through)
  const rows = ledger.filter(x =>
    x.sku === sku &&
    x.status === 'posted' &&
    (x.kind === 'receipt' || x.kind === 'dispatch') &&
    utcDay(x.date) <= cutoff
  )

  if (tool === 'list_movements') {
    rows.sort((a, b) => {
      const dayA = utcDay(a.date)
      const dayB = utcDay(b.date)
      if (dayA !== dayB) return dayA < dayB ? 1 : -1
      return b.seq - a.seq
    })
    return {ids: rows.slice(0, limit).map(x => x.id)}
  }

  const grams = rows.reduce((total, x) => {
    const amount = Math.round(Number(x.qty) * (x.unit === 'kg' ? 1000 : 1))
    return total + (x.kind === 'receipt' ? amount : -amount)
  }, 0)

  return {sku, value: grams / 1000, unit: 'kg'}
}
