export function cents(amount: string) {
  const [whole = '0', fraction = ''] = amount.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

export function decimal(amount: bigint) {
  return `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`
}
