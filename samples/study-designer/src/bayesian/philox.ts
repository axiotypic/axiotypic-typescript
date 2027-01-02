import { NormalDistribution } from '@axiotypic/statistics'

const standard = new NormalDistribution()
const studySimulation = 516 // RandomStreamOperation.NumericsStudySimulation

export function validSeed(seed: number | bigint) {
  return typeof seed === 'bigint' ? seed >= 0n && seed < 2n ** 64n : Number.isSafeInteger(seed) && seed >= 0
}

// PhiloxStreams.Create puts the low and high words of the seed before the size
// and operation. Convert each word separately so neither loses precision.
function key(seed: bigint, size: number, index: number) {
  let factor = 0x43b0d7e5
  function scramble(word: number, multiplier: number) {
    const bits = word ^ factor
    factor = Math.imul(factor, multiplier)
    const x = Math.imul(bits, factor)
    return x ^ (x >>> 16)
  }
  const low = Number(seed & 0xffff_ffffn)
  const high = Number(seed >> 32n)
  const pool = [low, high, size, studySimulation].map((x) => scramble(x, 0x931e8875))
  function mix(target: number, source: number) {
    const other = scramble(source, 0x931e8875)
    const x = Math.imul(pool[target] as number, 0xca01f9dd) - Math.imul(other, 0x4973f715)
    pool[target] = x ^ (x >>> 16)
  }
  for (let source = 0; source < pool.length; source++) {
    for (let target = 0; target < pool.length; target++) {
      if (source !== target) mix(target, pool[source] as number)
    }
  }
  for (let i = 0; i < pool.length; i++) mix(i, index)
  factor = 0x8b51f9dd
  const words = pool.map((x) => BigInt(scramble(x, 0x58f38ded) >>> 0))
  const pair = (i: number) => (words[i] as bigint) | ((words[i + 1] as bigint) << 32n)
  return [pair(0), pair(2)] as const
}

// Philox4x64-10 uses both halves of each 128-bit product. The first block has
// counter 1. Even the largest study uses only the low word of the counter.
export function studyStream(seed: number | bigint, size: number, index: number) {
  if (!validSeed(seed)) throw new RangeError('Supply an exact unsigned 64-bit simulation seed.')
  const [first, second] = key(BigInt(seed), size, index)
  let counter = 0n
  let block: bigint[] = []
  let next = 0
  function word() {
    if (next === block.length) {
      let a = ++counter
      let b = 0n
      let c = 0n
      let d = 0n
      let left = first
      let right = second
      for (let round = 0; round < 10; round++) {
        const x = a * 0xd2e7470ee14c6c93n
        const y = c * 0xca5a826395121157n
        a = (y >> 64n) ^ b ^ left
        b = BigInt.asUintN(64, y)
        c = (x >> 64n) ^ d ^ right
        d = BigInt.asUintN(64, x)
        left = BigInt.asUintN(64, left + 0x9e3779b97f4a7c15n)
        right = BigInt.asUintN(64, right + 0xbb67ae8584caa73bn)
      }
      block = [a, b, c, d]
      next = 0
    }
    return block[next++] as bigint
  }
  const analysisSeed = word()
  function normal() {
    let bits = word() >> 11n
    while (bits === 0n) bits = word() >> 11n
    return standard.quantile(Number(bits) / 2 ** 53)
  }
  return { analysisSeed, normal }
}
