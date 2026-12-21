import { useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { black } from './score'
import glass from './glass.glsl?raw'

export type Pose = {
  side: number
  center: number
  positions: number[]
  fingers: number[]
  pressed: boolean[]
  blacks: boolean[]
}
export function pose(
  notes: number[],
  side: number,
  axis: (n: number) => number,
  held: Set<number>,
): Pose | null {
  if (!notes.length || notes.length > 5) return null
  const sorted = [...notes].sort((a, b) => side * (a - b))
  const points = sorted.map(axis)
  if (Math.abs(points.at(-1)! - points[0]) > 8) return null
  const anchor = axis(side === 1 ? 60 : 55)
  const offset = Math.round(side * (points[0] - anchor))
  const first =
    side === 1 && offset === 5 ? 4 : side === 1 && offset === 4 ? 3 : Math.max(0, Math.min(4, offset))
  const fingers =
    points.length === 1
      ? [first]
      : [0, 1, 2, 3, 4].slice(0, points.length).map((_, i) => Math.round((i * 4) / (points.length - 1)))
  const center = points.length === 1 ? points[0] + (2 - first) * side : (points[0] + points.at(-1)!) / 2
  const positions = Array.from({ length: 5 }, (_, i) => center + side * (i - 2))
  fingers.forEach((f, i) => {
    positions[f] = points[i]
  })
  if (points.length > 1)
    for (let i = 1; i < 5; i++)
      if (!fingers.includes(i)) {
        const low = fingers.filter((x) => x < i).at(-1)!,
          high = fingers.find((x) => x > i)!
        positions[i] = positions[low] + ((i - low) * (positions[high] - positions[low])) / (high - low)
      }
  return {
    side,
    center,
    positions,
    fingers,
    pressed: sorted.map((n) => held.has(n)),
    blacks: sorted.map(black),
  }
}

// White-key units, thumb to little finger. Middle finger is longest;
// the knuckle line and fingertips follow different arches.
const tipHeights = [3.84, 5.15, 5.75, 5.26, 4.38]
const knuckleHeights = [2.26, 3.4, 3.62, 3.38, 3.07]
const fingerRadii = [0.34, 0.305, 0.317, 0.286, 0.247]
const fingertipY = (p: Pose, i: number, f: number) =>
  p.blacks[i] ? Math.max(5.99, tipHeights[f] + 0.28) : tipHeights[f]
// Build each finger from its knuckle through two joints to its key contact.
// The geometry lives in a right-handed frame and is mirrored for the left.
function skeleton(p: Pose) {
  const joints: T.Vector4[] = [],
    lights: number[] = []
  for (let f = 0; f < 5; f++) {
    const i = p.fingers.indexOf(f),
      active = i >= 0,
      pressed = p.pressed[i]
    const k = [-0.83, -0.8, -0.1, 0.61, 1.23][f]
    const x = active ? (p.positions[f] - p.center) * p.side : [-1.94, -0.94, -0.095, 0.738, 1.49][f]
    const y = fingertipY(p, i, f) - (pressed ? 0.12 : 0)
    const z = pressed ? 0.24 : active ? 0.44 : 0.68
    const r = fingerRadii[f]
    const start = knuckleHeights[f]
    const bend = active ? 0.08 : 0.25
    if (f === 0) {
      joints.push(
        new T.Vector4(k, start, 0.64, 0.47),
        new T.Vector4(k * 0.56 + x * 0.44, 3.08, 0.7, 0.377),
        new T.Vector4(k * 0.21 + x * 0.79, y - 0.275, 0.63, 0.306),
        new T.Vector4(x, y, z, 0.286),
      )
    } else {
      const dir = f === 4 ? 0.089 : f === 1 ? -0.093 : f === 3 ? 0.036 : -0.017
      joints.push(
        new T.Vector4(k, start, 1.11, r * 1.16),
        new T.Vector4(
          k * 0.52 + x * 0.48 + dir,
          start + (y - start) * 0.59,
          1.33 + (active ? -0.13 : 0.07),
          r * 0.977,
        ),
        new T.Vector4(
          k * 0.12 + x * 0.88 + dir * 0.66,
          y + bend * 0.76,
          1.0 + (active ? -0.19 : 0.06),
          r * 0.88,
        ),
        new T.Vector4(x, y, z, r * 0.81),
      )
    }
    lights.push(pressed ? 1 : active ? 0.19 : 0)
  }
  return { joints, lights }
}
const vertexShader = `varying vec2 plane;void main(){plane=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`
const height = 8
export function Hands({ poses, count, numbers }: { poses: Pose[]; count: number; numbers: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const [fallback, setFallback] = useState(false)
  const geometry = JSON.stringify(poses)
  useEffect(() => {
    const el = host.current!
    let renderer: T.WebGLRenderer
    try {
      renderer = new T.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'low-power' })
    } catch {
      setFallback(true)
      return
    }
    el.appendChild(renderer.domElement)
    const scene = new T.Scene(),
      camera = new T.OrthographicCamera(0, count, height, 0, 0.1, 100)
    camera.position.set(0, 0, 20)
    const surface = new T.PlaneGeometry(10, 7).translate(0, 3.5, 0)
    const slots = [-1, 1].map((side) => {
      const uniforms = {
        side: { value: side },
        joints: { value: Array.from({ length: 20 }, () => new T.Vector4()) },
        lights: { value: [0, 0, 0, 0, 0] },
        pixel: { value: 0.028 },
        lift: { value: 0 },
      }
      const material = new T.ShaderMaterial({
        vertexShader,
        fragmentShader: glass,
        transparent: true,
        depthWrite: false,
        uniforms,
      })
      const mesh = new T.Mesh(surface, material)
      scene.add(mesh)
      mesh.visible = false
      return { side, mesh, uniforms }
    })
    let frame = 0
    const resize = () => {
      if (!el.clientWidth) return
      const scale = Math.min(1.65, devicePixelRatio)
      renderer.setPixelRatio(scale)
      renderer.setSize(el.clientWidth, el.clientHeight)
      for (const slot of slots)
        slot.uniforms.pixel.value = Math.max(0.009, count / (el.clientWidth * scale))
      renderer.render(scene, camera)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    const update = () => {
      cancelAnimationFrame(frame)
      const data: Pose[] = JSON.parse(el.dataset.pose!)
      const actions = slots.map(({ side, mesh, uniforms: u }) => {
        const p = data.find((d) => d.side === side)
        if (!p) {
          mesh.visible = false
          return
        }
        const { joints, lights } = skeleton(p)
        const initial = !mesh.visible
        const from = initial ? p.center : mesh.position.x
        const start = initial ? joints : u.joints.value.map((v) => v.clone())
        const old = initial ? lights : [...u.lights.value]
        mesh.visible = true
        return (t: number) => {
          mesh.position.x = from + (p.center - from) * t
          u.lift.value = 0.18 * Math.min(1, Math.abs(p.center - from)) * Math.sin(t * Math.PI)
          u.joints.value.forEach((v, i) => v.lerpVectors(start[i], joints[i], t))
          lights.forEach((n, i) => (u.lights.value[i] = old[i] + (n - old[i]) * t))
        }
      })
      const begin = performance.now()
      const animate = () => {
        const t = Math.min(1, (performance.now() - begin) / 155)
        actions.forEach((f) => f?.(1 - (1 - t) ** 3))
        renderer.render(scene, camera)
        if (t < 1) frame = requestAnimationFrame(animate)
      }
      animate()
    }
    el.addEventListener('pose', update)
    resize()
    update()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      el.removeEventListener('pose', update)
      surface.dispose()
      slots.forEach((s) => s.mesh.material.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [count])
  useEffect(() => {
    host.current?.dispatchEvent(new Event('pose'))
  }, [geometry])
  return (
    <div className="hands" ref={host} data-pose={geometry}>
      {(numbers || fallback) &&
        poses.flatMap((p) =>
          p.fingers.map((f, i) => (
            <b
              key={p.side + ':' + f}
              className={p.side === 1 ? 'right' : 'left'}
              style={{
                left: (p.positions[f] / count) * 100 + '%',
                bottom: ((fingertipY(p, i, f) + 0.62) / height) * 100 + '%',
              }}
            >
              {f + 1}
            </b>
          )),
        )}
    </div>
  )
}
