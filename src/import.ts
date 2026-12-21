import type { Frame, Song } from './score'
import { Midi } from '@tonejs/midi'
import { unzipSync, strFromU8 } from 'fflate'
export async function loadSong(file: File): Promise<Song> {
  if (file.size > 8 * 1024 * 1024) throw Error('曲谱文件需小于 8 MB')
  const buf = new Uint8Array(await file.arrayBuffer())
  let title = file.name.replace(/\.[^.]+$/, ''),
    bpm = 90,
    meter = '4/4'
  const frames = new Map<number, Frame>()
  function note(pos: number, n: number, left: boolean, duration: number, finger?: number) {
    if (
      !Number.isInteger(n) ||
      n < 21 ||
      n > 108 ||
      !Number.isFinite(pos) ||
      pos < 0 ||
      !isFinite(duration)
    )
      return
    const beat = Math.round(pos * 24) / 24
    const f =
      frames.get(beat) ?? ({ beat, left: [], right: [], duration: Math.max(0.1, duration) } as Frame)
    const hand = left ? f.left : f.right
    if (!hand.includes(n)) hand.push(n)
    const lengths = (f.lengths ??= {})
    lengths[n] = Math.max(lengths[n] ?? 0, duration, 1 / 96)
    f.duration = Math.max(f.duration, lengths[n])
    if (finger && Number.isInteger(finger) && finger >= 1 && finger <= 5) {
      const hints = (f.fingering ??= {})
      const group = (hints[left ? 'left' : 'right'] ??= {})
      group[n] = finger
    }
    frames.set(beat, f)
    return f
  }
  if (/\.midi?$/i.test(file.name)) {
    const m = new Midi(buf)
    bpm = m.header.tempos[0]?.bpm || 90
    meter = m.header.timeSignatures[0]?.timeSignature.join('/') || meter
    const tracks = m.tracks.filter((t) => !t.instrument.percussion && t.notes.length)
    const avg = (t: (typeof tracks)[number]) => t.notes.reduce((s, n) => s + n.midi, 0) / t.notes.length
    const low = tracks.length === 2 ? [...tracks].sort((a, b) => avg(a) - avg(b))[0] : null
    for (const t of tracks)
      for (const n of t.notes)
        note(
          n.ticks / m.header.ppq,
          n.midi,
          low ? t === low : n.midi < 60,
          n.durationTicks / m.header.ppq,
        )
  } else {
    let data = buf
    if (/\.mxl$/i.test(file.name)) {
      let size = 0
      const zip = unzipSync(buf, {
        filter: (f) => {
          if (!/\.(musicxml|xml)$/i.test(f.name) || f.name.startsWith('META-INF/')) return false
          size += f.originalSize
          if (size > 16000000) throw Error('解压后曲谱过大')
          return true
        },
      })
      data = Object.values(zip)[0]
      if (!data) throw Error('压缩包中没有找到乐谱')
    }
    const xml = new DOMParser().parseFromString(strFromU8(data), 'application/xml')
    const read = (el: Element | Document, sel: string) =>
      el.querySelector(sel)?.textContent?.trim() || ''
    if (!xml.querySelector('score-partwise')) throw Error('需要分部排列的 MusicXML 乐谱')
    title = read(xml, 'work-title') || title
    bpm = Number(xml.querySelector('sound[tempo]')?.getAttribute('tempo')) || 90
    meter = (read(xml, 'time beats') || 4) + '/' + (read(xml, 'time beat-type') || 4)
    const parts = xml.querySelectorAll('score-partwise > part')
    parts.forEach((part, index) => {
      const ties = new Map<string, Frame>()
      let div = 1,
        start = 0
      for (const measure of part.querySelectorAll('measure')) {
        let time = start,
          end = start,
          prev = start
        for (const el of measure.children) {
          if (el.localName === 'attributes') {
            div = +read(el, 'divisions') || div
            continue
          }
          const dur = +read(el, 'duration') / div
          if (el.localName === 'backup') {
            time -= dur
            continue
          }
          if (el.localName === 'forward') {
            time += dur
            end = Math.max(end, time)
            continue
          }
          if (el.localName !== 'note' || el.querySelector('grace')) continue
          if (!el.querySelector('chord')) {
            prev = time
            time += dur
            end = Math.max(end, time)
          }
          if (!el.querySelector('pitch')) continue
          const n =
            12 * (+read(el, 'octave') + 1) +
            'C D EF G A B'.indexOf(read(el, 'step')) +
            Number(read(el, 'alter'))
          const staff = read(el, 'staff')
          const key = [staff, read(el, 'voice'), n].join('/')
          const tied = el.querySelector('tie[type="stop"], tied[type="stop"]') && ties.get(key)
          if (tied && tied.lengths) {
            tied.lengths[n] = Math.max(tied.lengths[n], prev + dur - tied.beat)
            tied.duration = Math.max(tied.duration, tied.lengths[n])
            if (!el.querySelector('tie[type="start"], tied[type="start"]')) ties.delete(key)
            continue
          }
          const frame = note(
            prev,
            n,
            staff ? +staff === 2 : parts.length === 2 ? index === 1 : n < 60,
            dur,
            Number(read(el, 'technical fingering')),
          )
          if (frame && el.querySelector('tie[type="start"], tied[type="start"]')) ties.set(key, frame)
        }
        start = end
      }
    })
  }
  if (!frames.size || frames.size > 30000) throw Error('请选择含有 1 至 30000 组音符的钢琴谱')
  const list = [...frames.values()].sort((a, b) => a.beat - b.beat)
  const [num, den] = meter.split('/').map(Number)
  const beats = (num * 4) / den
  if (!isFinite(beats) || beats < 0.25 || beats > 32) throw Error('无法识别拍号')
  return {
    title,
    author: '本地曲谱',
    bpm: Math.max(30, Math.min(220, Math.round(bpm))),
    meter,
    beats,
    frames: list,
  }
}
