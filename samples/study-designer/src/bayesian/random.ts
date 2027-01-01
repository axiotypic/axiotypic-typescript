// Use SplitMix64 to expand the entire analysis seed into the four words of xoshiro128**.
function mix(value: bigint) {
  let z = BigInt.asUintN(64, value + 0x9e3779b97f4a7c15n)
  z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n)
  z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn)
  return z ^ (z >> 31n)
}

// Mix the chain index into both pairs so the chains also start at different positions.
export function randomSource(seed: bigint, chain: number) {
  if (seed < 0n || seed > 0xffff_ffff_ffff_ffffn) throw new RangeError('Supply an unsigned 64-bit analysis seed.')
  const first = mix(seed ^ mix(BigInt(chain)))
  const second = mix(first + BigInt(chain + 1))
  let a = Number(first & 0xffff_ffffn)
  let b = Number(first >> 32n)
  let c = Number(second & 0xffff_ffffn)
  let d = Number(second >> 32n)
  function uniform() {
    const x = Math.imul(b, 5)
    const result = Math.imul((x << 7) | (x >>> 25), 9)
    const shifted = b << 9
    c ^= a
    d ^= b
    b ^= c
    a ^= d
    c ^= shifted
    d = (d << 11) | (d >>> 21)
    return ((result >>> 0) + 0.5) / 2 ** 32
  }
  const normal = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform())
  return { uniform, normal }
}
