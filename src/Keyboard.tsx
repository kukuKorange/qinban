import {
  memo,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type Ref,
  type RefObject,
} from 'react'
import { black, name, type Frame, type Hand } from './score'

export type KeyFeedback = { paint: (n: number, pressed: boolean) => void }

// Keep key nodes stable. Live highlights are written during the input event,
// without waiting for a render of the score, controls, or WebGL hands.
export const Keyboard = memo(function Keyboard({
  ref,
  notes,
  frame,
  mode,
  demo,
  teacher,
  held,
  bad,
  fire,
}: {
  ref: Ref<KeyFeedback>
  notes: number[]
  frame: Frame | undefined
  mode: Hand
  demo: boolean
  teacher: number[]
  held: Set<number>
  bad: number | null
  fire: RefObject<(note: number, velocity: number, touch?: boolean) => void>
}) {
  const root = useRef<HTMLDivElement>(null)
  const keys = useMemo(() => {
    const count = notes.filter((n) => !black(n)).length
    let white = 0
    return notes.map((n) => {
      const dark = black(n)
      const left = dark ? white - 0.3 : white++
      return (
        <button
          key={n}
          aria-label={name(n)}
          className={dark ? 'key black' : 'key'}
          style={{ width: (dark ? 60 : 100) / count + '%', left: (left * 100) / count + '%' }}
          onPointerDown={(e) => {
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            fire.current(n, 88, true)
          }}
          onLostPointerCapture={() => fire.current(n, 0, true)}
        >
          {!dark && <span className={n % 12 ? 'optional' : ''}>{name(n)}</span>}
        </button>
      )
    })
  }, [notes, fire])

  function paint(n: number, pressed: boolean) {
    const el = root.current?.children[n - notes[0]]
    if (!el) return
    el.classList.toggle(demo ? 'played' : 'active', pressed)
    el.setAttribute('aria-pressed', String(pressed))
  }
  useImperativeHandle(ref, () => ({ paint }), [notes, demo])
  // Restore held keys when changing the displayed range or switching modes.
  useLayoutEffect(() => {
    const elements = root.current!.children
    notes.forEach((n, i) => {
      const key = elements[i]
      const left = mode !== 'right' && !!frame?.left.includes(n)
      key.classList.toggle('l', left)
      key.classList.toggle('r', !left && mode !== 'left' && !!frame?.right.includes(n))
      key.classList.toggle('bad', bad === n)
      key.classList.toggle('active', demo ? teacher.includes(n) : held.has(n))
      key.classList.toggle('played', demo && held.has(n))
      if (key.getAttribute('aria-pressed') !== String(held.has(n)))
        key.setAttribute('aria-pressed', String(held.has(n)))
    })
  }, [notes, frame, mode, demo, teacher, held, bad])
  return (
    <div ref={root} className="keyboard">
      {keys}
    </div>
  )
})
