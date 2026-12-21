export type Hand = 'left' | 'right' | 'both'
export type Frame = {
  beat: number
  left: number[]
  right: number[]
  duration: number
  lengths?: Record<number, number>
  fingering?: Partial<Record<'left' | 'right', Record<number, number>>>
}
export type Song = {
  title: string
  author: string
  bpm: number
  beats: number
  meter: string
  frames: Frame[]
}
const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const name = (n: number) => names[n % 12] + (Math.floor(n / 12) - 1)
export const degree = (n: number) =>
  ['1', '♯1', '2', '♯2', '3', '4', '♯4', '5', '♯5', '6', '♯6', '7'][n % 12]
export const black = (n: number) => names[n % 12].includes('♯')
export const required = (f: Frame, h: Hand) =>
  h === 'both' ? [...new Set([...f.left, ...f.right])] : f[h]
const harmony: Record<string, number[]> = {
  C: [48, 52, 55],
  F: [48, 53, 57],
  G: [47, 50, 55],
  A: [48, 52, 57],
  D: [50, 53, 57],
}
function make(title: string, author: string, bpm: number, melody: string, changes: string): Song {
  const frames: Frame[] = []
  const notes = melody.replaceAll(' ', '')
  for (let i = 0; i < notes.length; i++) {
    const val = notes[i]
    if (val === '-') {
      frames[frames.length - 1].duration++
      continue
    }
    const chord = changes[i >> 2]
    frames.push({
      beat: i,
      right: [[0, 60, 62, 64, 65, 67, 69, 71, 72][+val]],
      left: i % 4 === 0 ? [...harmony[chord]] : [],
      duration: 1,
    })
  }
  // Authored fingerings for the short beginner arrangements, in note order.
  const melodyFingers: Record<string, string> = {
    小星星: '1144555 4433221 5544332 5544332 1144555 4433221',
    欢乐颂: '33455432 1123322 33455432 1123211',
    两只老虎: '1231 1231 345 345 4543 21 4543 21 151 151',
  }
  const line = melodyFingers[title].replaceAll(' ', '')
  for (const [i, f] of frames.entries()) {
    f.fingering = { right: { [f.right[0]]: Number(line[i]) } }
    if (f.left.length) {
      const middle = changes[Math.floor(f.beat / 4)] === 'F' ? 2 : 3
      f.fingering.left = { [f.left[0]]: 5, [f.left[1]]: middle, [f.left[2]]: 1 }
    }
  }
  return { title, author, bpm, frames, meter: '4/4', beats: 4 }
}
export const books = [
  make(
    '小星星',
    '法国民谣',
    84,
    '1155 665- 4433 221- 5544 332- 5544 332- 1155 665- 4433 221-',
    'CFFCGCGCCFFC',
  ),
  make('欢乐颂', '贝多芬', 92, '3345 5432 1123 322- 3345 5432 1123 211-', 'CGCGCGCC'),
  make('两只老虎', '法国民谣', 88, '1231 1231 345- 345- 5654 31-- 5654 31-- 151- 151-', 'CCFFGCGCCC'),
]
export class Gate {
  held = new Set<number>()
  fresh = new Set<number>()
  clear() {
    this.held.clear()
    this.fresh.clear()
  }
  seek() {
    this.fresh.clear()
  }
  push(n: number, down: boolean, target: number[]) {
    if (!down) {
      this.held.delete(n)
      this.fresh.delete(n)
      return false
    }
    if (this.held.has(n)) return false
    this.held.add(n)
    this.fresh.add(n)
    const pass = target.length > 0 && target.every((k) => this.fresh.has(k))
    if (pass) this.seek()
    return pass
  }
}

// The score cursor in follow mode is an input target, never a playback clock.
export function nextTarget(frames: Frame[], hand: Hand, from: number, through = frames.length - 1) {
  for (let i = Math.max(0, from); i <= Math.min(through, frames.length - 1); i++) {
    if (required(frames[i], hand).length) return i
  }
  return frames.length
}
