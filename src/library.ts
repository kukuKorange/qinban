import type { Song } from './score'

export async function practiceLibrary(signal: AbortSignal): Promise<{ songs: Song[]; failed: number }> {
  const token = location.hash.slice(1)
  if (!token) return { songs: [], failed: 0 }
  async function get(path: string) {
    const response = await fetch(path, {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      mode: 'same-origin',
      redirect: 'error',
      signal,
    })
    if (!response.ok) throw Error('配对已失效')
    return response
  }
  const files: { name: string; path: string }[] = await (await get('/practice')).json()
  if (!files.length) return { songs: [], failed: 0 }
  const { loadSong } = await import('./import')
  const songs: Song[] = []
  for (const { path, name } of files) {
    if (!/^\/practice\/\d+$/.test(path)) continue
    try {
      const blob = await (await get(path)).blob()
      const song = await loadSong(new File([blob], name))
      song.title = name.replace(/^\d+\s*-\s*/, '').replace(/\.[^.]+$/, '')
      songs.push(song)
    } catch (e) {
      if (signal.aborted) throw e
    }
  }
  return { songs, failed: files.length - songs.length }
}
