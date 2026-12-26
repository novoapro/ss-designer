import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { bodyOf, GOBOS, typeFor, type FullBody } from '../../../../packages/model/src/body.ts'
import { headSetup, restAim, type HeadSetup, type MotorAim } from '../../../../packages/model/src/direction.ts'
import type { FixtureType } from '../../../../packages/model/src/fixture-type.ts'
import { OBJECT_COLOURS, holderOf, placesOf, type Place, type Room, type RoomObject } from '../../../../packages/model/src/room.ts'
import { effectsOf, lampColour, programColour, strobeOn, type Signal } from '../../../../packages/model/src/simulate.ts'
import type { Fixture, AiContext, Project } from '../api'
import { goboSheet } from './gobos'
import { AIR_FRAGMENT, AIR_VERTEX, BLOOM_FRAGMENT, FINAL_FRAGMENT, FRONT_FRAGMENT, FRONT_VERTEX, PUFF_FRAGMENT, PUFF_VERTEX, SCREEN_VERTEX, SURFACE_FRAGMENT, SURFACE_VERTEX, TEXELS } from './shaders'

/** Draws the room, the lights in it and the haze. It knows nothing of loops: every frame it is told what signal each light gets. */
export type ViewName = 'front' | 'floor' | 'booth' | 'side' | 'top'
export interface Options { /** Shows strobes as real flashes. */ flash: boolean; /** 0 to 1. */ haze: number; /** 0 to 1: how well you see the room itself. */ daylight: number; crowd: boolean }
export interface Picked { kind: 'light' | 'object'; id: string }
const MOST_BEAMS = 160, MOST_PUFFS = 140, RAD = Math.PI / 180, GLSL3 = THREE.GLSL3
const HOUSING = { black: 0x15171b, grey: 0x50565e, silver: 0x9aa1a9, white: 0xd8dadd }
/** Pan and tilt motors need time: about this many degrees a second at most. */
const PAN_SPEED = 260, TILT_SPEED = 190

type Uniforms = Record<string, THREE.IUniform>
interface Lamp {
  fixture: Fixture; type: FixtureType; body: FullBody; place: Required<Place>; root: THREE.Group; materials: THREE.ShaderMaterial[]; front: Uniforms | undefined
  yoke?: THREE.Group; head?: THREE.Group; setup?: HeadSetup; aim?: MotorAim; rest: MotorAim | undefined
  /** How far each thing that turns by itself has come, in turns. */
  gobo: number; cycle: number; prism: number; motor: number; laser: number
}
const linear = (hex: string) => new THREE.Color(hex) // three keeps colours linear inside
const random = (seed: number) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

export class RoomEngine {
  readonly canvas: HTMLCanvasElement
  readonly controls: OrbitControls
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(46, 1, 0.05, 200)
  private world = new THREE.Group(); private lights = new THREE.Group()
  private target: THREE.WebGLRenderTarget; private air: THREE.WebGLRenderTarget; private bloom: THREE.WebGLRenderTarget[]
  private data = new Float32Array(MOST_BEAMS * TEXELS * 4); private texture: THREE.DataTexture; private count = 0
  private shared: Uniforms; private airUniforms: Uniforms; private puffUniforms: Uniforms
  private airScene = new THREE.Scene(); private cones: THREE.InstancedBufferGeometry; private puffs: THREE.BufferGeometry
  private screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); private screenScene = new THREE.Scene(); private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private bloomMaterial: THREE.ShaderMaterial; private finalMaterial: THREE.ShaderMaterial
  private lamps = new Map<string, Lamp>(); private objects = new Map<string, THREE.Object3D>(); private people: THREE.InstancedMesh[] = []
  private room: Room | undefined; private project: Pick<Project, 'venue' | 'context'> | undefined; private layout = ''
  private smoke: { at: THREE.Vector3; speed: THREE.Vector3; age: number; life: number; size: number; colour: THREE.Color }[] = []; private thick = 0; private owed = new Map<string, number>()
  private dirty = true; private flying: { from: THREE.Vector3; to: THREE.Vector3; lookFrom: THREE.Vector3; lookTo: THREE.Vector3; t: number } | undefined
  private slow = 0; private quality = 2; private chosen: Picked | undefined; private outline: THREE.Group | undefined
  /** How many lights gave light in the last picture. */
  lit = 0

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; this.renderer.autoClear = false // the last pass makes the picture itself
    this.renderer.setClearColor(0x000000, 1)
    this.controls = new OrbitControls(this.camera, canvas)
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, maxPolarAngle: Math.PI * 0.53, minDistance: 0.4, maxDistance: 60, zoomSpeed: 0.7 })
    this.controls.addEventListener('change', () => { this.dirty = true }); this.controls.addEventListener('start', () => { this.flying = undefined })
    this.texture = new THREE.DataTexture(this.data, TEXELS, MOST_BEAMS, THREE.RGBAFormat, THREE.FloatType)
    const gobos = new THREE.CanvasTexture(goboSheet()); gobos.flipY = false; gobos.colorSpace = THREE.NoColorSpace; gobos.minFilter = THREE.LinearMipmapLinearFilter; gobos.generateMipmaps = true
    this.shared = { beams: { value: this.texture }, gobos: { value: gobos }, count: { value: 0 }, ambient: { value: 0.05 }, glow: { value: new THREE.Color(0) } }
    const half = { type: THREE.HalfFloatType, depthBuffer: false }
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }); this.target.depthTexture = new THREE.DepthTexture(4, 4); this.target.depthTexture.type = THREE.UnsignedIntType
    this.air = new THREE.WebGLRenderTarget(4, 4, half); this.bloom = Array.from({ length: 4 }, () => new THREE.WebGLRenderTarget(4, 4, half))

    const depth = { value: this.target.depthTexture }, size = { value: new THREE.Vector2(1, 1) }
    this.airUniforms = { beams: this.shared.beams!, gobos: this.shared.gobos!, depth, size, back: { value: new THREE.Matrix4() }, haze: { value: 0.5 }, time: { value: 0 }, steps: { value: 14 }, longest: { value: 20 } }
    this.puffUniforms = { depth, size, tall: { value: 1 } }
    const cone = new THREE.CylinderGeometry(1, 1, 1, 24, 1); cone.translate(0, 0.5, 0)
    this.cones = new THREE.InstancedBufferGeometry(); this.cones.index = cone.index; this.cones.setAttribute('position', cone.getAttribute('position')); this.cones.setAttribute('index', new THREE.InstancedBufferAttribute(Float32Array.from({ length: MOST_BEAMS }, (_, i) => i), 1)); this.cones.instanceCount = 0
    const additive = { glslVersion: GLSL3, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const
    // Only the far side of each cone is drawn, so it also works when you stand in a beam.
    const beams = new THREE.Mesh(this.cones, new THREE.ShaderMaterial({ vertexShader: AIR_VERTEX, fragmentShader: AIR_FRAGMENT, uniforms: this.airUniforms, side: THREE.BackSide, ...additive }))
    this.puffs = new THREE.BufferGeometry(); for (const name of ['puff', 'tone']) this.puffs.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MOST_PUFFS * 4), 4)); this.puffs.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOST_PUFFS * 3), 3)); this.puffs.setDrawRange(0, 0)
    const puffs = new THREE.Points(this.puffs, new THREE.ShaderMaterial({ vertexShader: PUFF_VERTEX, fragmentShader: PUFF_FRAGMENT, uniforms: this.puffUniforms, ...additive }))
    beams.frustumCulled = puffs.frustumCulled = false; this.airScene.add(beams, puffs)

    const pass = (fragmentShader: string, uniforms: Uniforms) => new THREE.ShaderMaterial({ glslVersion: GLSL3, vertexShader: SCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false })
    this.bloomMaterial = pass(BLOOM_FRAGMENT, { from: { value: null }, air: { value: null }, way: { value: new THREE.Vector2() }, first: { value: 0 } })
    this.finalMaterial = pass(FINAL_FRAGMENT, { scene: { value: this.target.texture }, air: { value: this.air.texture }, bloomA: { value: this.bloom[1]!.texture }, bloomB: { value: this.bloom[3]!.texture }, dot1: { value: new THREE.Vector2() }, exposure: { value: 1.15 } })
    this.screen.frustumCulled = false; this.screenScene.add(this.screen)
    this.scene.add(this.world, this.lights)
  }

  // ---------------------------------------------------------------- what stands in the room

  private surface(base: THREE.ColorRepresentation, extra: Uniforms = {}, side: THREE.Side = THREE.FrontSide) {
    return new THREE.ShaderMaterial({ glslVersion: GLSL3, vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT, side, uniforms: { ...this.shared, base: { value: new THREE.Color(base) }, grid: { value: 0 }, shine: { value: 0.03 }, chosen: { value: 0 }, ...extra } })
  }
  private box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b }
  private bar(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), m); c.position.copy(a).lerp(b, 0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); return c }

  private thing(o: RoomObject, open: boolean): THREE.Object3D {
    const people = o.kind === 'crowd', g = new THREE.Group(), m = this.surface(people ? 0xffffff : o.colour ?? OBJECT_COLOURS[o.kind]), { width: w, height: h, depth: d } = o
    g.position.set(o.x, o.z, o.y); g.rotation.y = (o.turn ?? 0) * RAD
    switch (o.kind) {
      case 'truss': {
        // Four tubes with a zigzag between them.
        const r = Math.min(0.025, h / 8), t = Math.max(h, d) - r * 2, n = Math.max(2, Math.round(w / 0.45)), v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
        const parts: THREE.Mesh[] = []
        for (const y of [r, t + r]) for (const z of [-t / 2, t / 2]) parts.push(this.bar(v(-w / 2, y, z), v(w / 2, y, z), r, m))
        for (let i = 0; i < n; i++) { const a = -w / 2 + (w / n) * i, b = a + w / n, up = i % 2 ? t + r : r, down = i % 2 ? r : t + r; for (const z of [-t / 2, t / 2]) parts.push(this.bar(v(a, up, z), v(b, down, z), r * 0.55, m)) }
        if (o.z > 0.6) for (const x of [-w / 2, w / 2]) if (open || w < 40) parts.push(this.box(0.09, o.z, 0.09, m, x, -o.z / 2, 0), this.box(0.5, 0.03, 0.5, m, x, -o.z + 0.015, 0))
        g.add(...parts); break
      }
      case 't-stand': {
        // A pole on three legs with a bar across.
        const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), foot = d / 2
        g.add(this.bar(v(0, 0.08, 0), v(0, h * 0.55, 0), 0.026, m), this.bar(v(0, h * 0.5, 0), v(0, h, 0), 0.02, m), this.bar(v(-w / 2, h - 0.025, 0), v(w / 2, h - 0.025, 0), 0.025, m))
        for (let i = 0; i < 3; i++) { const x = Math.sin(i * 2.09) * foot, z = Math.cos(i * 2.09) * foot; g.add(this.bar(v(0, Math.min(0.9, h * 0.4), 0), v(x, 0.015, z), 0.014, m), this.bar(v(0, 0.15, 0), v(x * 0.55, Math.min(0.9, h * 0.4) * 0.45, z * 0.55), 0.009, m)) }
        break
      }
      case 'booth': g.add(this.box(w, h, d, m, 0, h / 2), this.box(w * 1.04, 0.04, d * 1.1, this.surface(0x31353d), 0, h + 0.02)); for (const x of [-0.27, 0, 0.27]) g.add(this.box(w * 0.22, 0.05, d * 0.55, this.surface(0x0e0f12, { shine: { value: 0.2 } }), x * w, h + 0.065)); break
      case 'speaker': g.add(this.box(w, h, d, m, 0, h / 2)); for (const [y, r] of [[0.3, 0.38], [0.72, 0.3]] as const) { const c = new THREE.Mesh(new THREE.CylinderGeometry(w * r, w * r, 0.02, 24), this.surface(0x2b2d31)); c.rotation.x = Math.PI / 2; c.position.set(0, h * y, d / 2 + 0.01); g.add(c) } break
      case 'table': { const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 28), m); top.scale.set(w, 1, d); top.position.y = h - 0.025; g.add(top, this.box(0.07, h, 0.07, m, 0, h / 2)); break }
      case 'pillar': { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, h, 24), m); c.scale.set(w, 1, d); c.position.y = h / 2; g.add(c); break }
      case 'crowd': g.add(...this.crowd(o, m)); break
      default: g.add(this.box(w, h, d, m, 0, h / 2)); if (o.kind === 'bar') g.add(this.box(w * 1.03, 0.05, d * 1.2, this.surface(0x6a4a30, { shine: { value: 0.12 } }), 0, h))
    }
    g.traverse((x) => { x.userData.picked = { kind: 'object', id: o.id } satisfies Picked })
    return g
  }
  private edges(o: RoomObject): THREE.Group {
    const g = new THREE.Group(), m = this.surface(0xffa030, { chosen: { value: 1.6 } }), w = o.width / 2 + 0.03, d = o.depth / 2 + 0.03, h = (o.kind === 'truss' ? Math.max(o.height, o.depth) : o.height) + 0.03, v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    for (const a of [-1, 1]) for (const b of [-1, 1]) g.add(this.bar(v(-w, a < 0 ? 0 : h, b * d), v(w, a < 0 ? 0 : h, b * d), 0.008, m), this.bar(v(a * w, b < 0 ? 0 : h, -d), v(a * w, b < 0 ? 0 : h, d), 0.008, m), this.bar(v(a * w, 0, b * d), v(a * w, h, b * d), 0.008, m))
    g.traverse((x) => { x.userData.picked = { kind: 'object', id: o.id } satisfies Picked })
    return g
  }
  /** Dancers, always in the same places. */
  private crowd(o: RoomObject, material: THREE.ShaderMaterial): THREE.InstancedMesh[] {
    const n = Math.min(180, Math.max(1, Math.round(o.width * o.depth * 0.9))), torso = new THREE.LatheGeometry([[0.001, 1.47], [0.05, 1.47], [0.06, 1.42], [0.17, 1.37], [0.2, 1.3], [0.175, 1.1], [0.145, 0.98], [0.165, 0.84], [0.13, 0.78]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 14), head = new THREE.SphereGeometry(0.1, 14, 12), legs = new THREE.CylinderGeometry(0.15, 0.09, 0.82, 10)
    torso.scale(1.12, 1, 0.66); head.scale(0.92, 1.18, 1); head.translate(0, 1.6, 0); legs.scale(1.05, 1, 0.7); legs.translate(0, 0.41, 0)
    // Half of them have an arm up, the others let them hang.
    const arm = (up: boolean, side: number) => { const g = new THREE.CapsuleGeometry(0.042, 0.5, 3, 8); g.translate(0, up ? 0.27 : -0.27, 0); g.rotateZ(side * (up ? -0.3 : 0.14)); g.translate(side * 0.21, 1.33, 0); return g }
    const body = torso, usual = new THREE.Color(OBJECT_COLOURS.crowd)
    const parts = [body, head, legs, arm(false, -1), arm(true, 1), arm(false, 1)].map((x) => new THREE.InstancedMesh(x, material, n)), one = new THREE.Matrix4(), turn = new THREE.Quaternion(), cols = Math.max(1, Math.round(Math.sqrt((n * o.width) / o.depth))), rows = Math.ceil(n / cols)
    for (let i = 0; i < n; i++) {
      const x = (((i % cols) + 0.5 + (random(i) - 0.5) * 0.7) / cols - 0.5) * o.width, z = ((Math.floor(i / cols) + 0.5 + (random(i + 500) - 0.5) * 0.7) / rows - 0.5) * o.depth, tall = (0.9 + random(i + 900) * 0.16) * (o.height / 1.75)
      turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI + (random(i + 70) - 0.5) * 1.6); one.compose(new THREE.Vector3(x, 0, z), turn, new THREE.Vector3(1, tall, 1))
      const cloth = new THREE.Color().setHSL(random(i + 33), 0.25, 0.35 + random(i + 21) * 0.5), skin = new THREE.Color().setHSL(0.07, 0.4, 0.45 + random(i + 44) * 0.8)
      const lifted = random(i + 61) > 0.5, gone = new THREE.Matrix4().makeScale(0, 0, 0)
      if (o.colour) cloth.set(o.colour).multiplyScalar(0.55 + random(i + 21) * 0.45); else cloth.multiply(usual)
      skin.multiply(usual)
      parts.forEach((p, k) => { p.setMatrixAt(i, k === (lifted ? 5 : 4) ? gone : one); p.setColorAt(i, k === 1 ? skin : k === 2 ? cloth.clone().multiplyScalar(0.6) : cloth) })
    }
    parts.forEach((p) => { p.userData.home = Array.from({ length: n }, (_, i) => { p.getMatrixAt(i, one); return one.elements[13]! }); p.frustumCulled = false }); this.people.push(...parts)
    return parts
  }

  private lampOf(f: Fixture, context: AiContext, place: Required<Place>, room: Room): Lamp {
    const type = typeFor(f, context), body = bodyOf(f, context), moves = f.capabilities.position, root = new THREE.Group(), shell = this.surface(HOUSING[body.housing], { shine: { value: 0.12 } }), dark = this.surface(0x0b0c0e, { shine: { value: 0.1 } }), [w, h, d] = [body.width / 100, body.height / 100, body.depth / 100]
    root.position.set(place.x, place.z, place.y)
    const lamp: Lamp = { fixture: f, type, body, place, root, materials: [shell, dark], front: undefined, rest: undefined, gobo: 0, cycle: 0, prism: 0, motor: 0, laser: 0 }
    const front = (fw: number, fh: number, round: boolean, z: number) => {
      const u: Uniforms = { strips: { value: Array.from({ length: 32 }, () => new THREE.Color(0)) }, cells: { value: new THREE.Vector2(body.columns, body.rows) }, whiteRows: { value: body.whiteRows }, white: { value: 0 }, dots: { value: body.shape === 'round' || type === 'blinder' ? 1 : 0 }, power: { value: 1 } }
      const m = new THREE.Mesh(round ? new THREE.CircleGeometry(Math.min(fw, fh) / 2, 32) : new THREE.PlaneGeometry(fw, fh), new THREE.ShaderMaterial({ glslVersion: GLSL3, vertexShader: FRONT_VERTEX, fragmentShader: FRONT_FRAGMENT, uniforms: u })); m.position.z = z
      lamp.front = u
      return m
    }
    const across = (r1: number, r2: number, long: number, m: THREE.Material, z = 0) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, long, 24), m); c.rotation.x = Math.PI / 2; c.position.z = z; return c }
    if (moves) {
      const setup = headSetup(this.project!.venue, context, f.id), up = setup.mount === 'hanging' ? 1 : -1, r = Math.min(w, h) * 0.36, yoke = new THREE.Group(), head = new THREE.Group(), drop = h * 0.5
      Object.assign(lamp, { yoke, head, setup, rest: restAim(setup) })
      root.add(this.box(w, h * 0.2, w * 0.9, shell, 0, up * drop, 0), this.box(w * 0.4, h * 0.03, 0.01, dark, 0, up * drop, w * 0.455))
      yoke.add(this.box(w * 0.98, h * 0.08, d * 0.45, shell, 0, up * h * 0.36, 0)); for (const x of [-1, 1]) yoke.add(this.box(w * 0.13, h * 0.46, d * 0.42, shell, x * w * 0.44, up * h * 0.14, 0))
      head.add(across(r, r * 0.86, h * 0.5, shell, 0), across(r * 1.06, r * 1.06, h * 0.05, dark, h * 0.25)); head.add(front(r * 1.8, r * 1.8, true, h * 0.28)); yoke.add(head); root.add(yoke)
    } else {
      root.rotation.order = 'YXZ'; root.rotation.set(-place.tilt * RAD, place.turn * RAD, 0)
      if (body.shape === 'round') root.add(across(Math.min(w, h) / 2, Math.min(w, h) * 0.38, d, shell), front(w * 0.92, h * 0.92, true, d / 2 + 0.004))
      else root.add(this.box(w, h, d, shell), type === 'derby' || type === 'laser' || type === 'smoke' ? front(w * 0.5, h * 0.4, false, d / 2 + 0.004) : front(w * 0.95, h * 0.92, false, d / 2 + 0.004))
      if (type === 'derby') { const dome = new THREE.Mesh(new THREE.SphereGeometry(Math.min(w, h) * 0.34, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), dark); dome.rotation.x = Math.PI / 2; dome.position.z = d / 2 - 0.02; dome.scale.setScalar(0.7); root.add(dome) }
      if (type === 'smoke') { const nozzle = across(0.03, 0.035, 0.09, dark, d / 2 + 0.04); nozzle.position.y = h * 0.32; root.add(nozzle) }
      const mark = this.box(w * 1.12, 0.02, 0.03, dark); mark.position.y = 0; root.add(mark)
      // Held up by something: a stand from below, unless it is on a truss or T-stand, or a truss or the ceiling is near.
      const hangs = (this.project!.context.fixtures[f.id]?.mount ?? (type === 'derby' || type === 'laser' || place.z > room.height - 1.1 ? 'hanging' : 'standing')) === 'hanging'
      if (!hangs && place.z > 0.5 && !holderOf(room, f.id)) {
        const pole = new THREE.Group(); pole.position.set(place.x, 0, place.y); const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
        pole.add(this.bar(v(0, 0, 0), v(0, place.z - h / 2, 0), 0.018, dark)); for (let i = 0; i < 3; i++) pole.add(this.bar(v(0, 0.5, 0), v(Math.sin(i * 2.09) * 0.38, 0.01, Math.cos(i * 2.09) * 0.38), 0.011, dark))
        this.lights.add(pole)
      }
    }
    root.traverse((x) => { x.userData.picked = { kind: 'light', id: f.id } satisfies Picked })
    this.lights.add(root)
    return lamp
  }

  private stopped = 1
  /** Builds what has changed: lights and things keep turning while others are moved. */
  build(project: Pick<Project, 'venue' | 'context'>, room: Room) {
    const first = !this.room, places = placesOf(project.venue.fixtures, project.context, room), layout = JSON.stringify([{ ...room, context: undefined, objects: room.objects.map((o) => ({ ...o, context: undefined })) }, [...places], project.venue.fixtures.map((f) => [f.id, bodyOf(f, project.context), typeFor(f, project.context), headSetup(project.venue, project.context, f.id)])])
    this.project = project; this.dirty = true
    if (layout === this.layout) return
    this.layout = layout; this.room = room; this.people = []
    for (const g of [this.world, this.lights]) { g.traverse((x) => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); (x.material as THREE.Material).dispose(); if (x instanceof THREE.InstancedMesh) x.dispose() } }); g.clear() }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(room.open ? room.width + 40 : room.width, room.open ? room.depth + 40 : room.depth), this.surface(room.open ? 0x4d5148 : 0x5a5450, { grid: { value: 1 }, shine: { value: room.open ? 0.01 : 0.1 } })); floor.rotation.x = -Math.PI / 2; floor.position.z = room.depth / 2; this.world.add(floor)
    // Seen from outside, the near walls are left out.
    if (!room.open) { const walls = this.box(room.width, room.height, room.depth, this.surface(0x75737a, { shine: { value: 0 } }, THREE.BackSide), 0, room.height / 2, room.depth / 2); walls.position.y -= 0.004; this.world.add(walls) }
    this.objects = new Map(room.objects.map((o) => { const t = this.thing(o, !!room.open); this.world.add(t); return [o.id, t] }))
    const old = this.lamps; this.lamps = new Map()
    for (const f of project.venue.fixtures) { const lamp = this.lampOf(f, project.context, places.get(f.id)!, room), was = old.get(f.id); if (was) { Object.assign(lamp, { gobo: was.gobo, cycle: was.cycle, prism: was.prism, motor: was.motor, laser: was.laser }); if (was.aim) lamp.aim = was.aim } this.lamps.set(f.id, lamp) }
    // Set once for the rig, as on a camera: a big one would burn out to white. Not by the moment, so dark stays dark and full stays full.
    const all = project.venue.fixtures.filter((f) => typeFor(f, project.context) !== 'smoke').reduce((sum, f) => sum + (bodyOf(f, project.context).watts / 100) ** 0.6, 0)
    this.stopped = Math.max(1, all / 9) ** -0.8; this.finalMaterial.uniforms.exposure!.value = 1.15 * this.stopped
    this.airUniforms.longest!.value = Math.min(30, Math.hypot(room.width, room.depth, room.height) * (room.open ? 1.6 : 1.05))
    if (first) this.look('front', true)
    this.choose(this.chosen)
  }

  // ---------------------------------------------------------------- looking around and choosing

  look(name: ViewName, now = false) {
    const r = this.room
    if (!r) return
    // Far enough back to have the whole width in the picture, also in a narrow window.
    const wide = Math.max(1, 1.5 / Math.max(0.4, this.camera.aspect)), v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    const [at, to] = { front: [v(0, r.height * 0.82, Math.max(r.depth * 1.12, r.width * 1.15) * wide), v(0, r.height * 0.4, r.depth * 0.22)], floor: [v(r.width * 0.06, 1.68, r.depth * 0.86), v(0, r.height * 0.48, 0.6)], booth: [v(0, 1.95, 0.35), v(0, 1.2, r.depth * 0.7)], side: [v(r.width * 0.95 * wide, r.height * 1.05, r.depth * 0.95), v(0, r.height * 0.3, r.depth * 0.35)], top: [v(0, Math.max(r.width, r.depth) * 1.25 * wide + r.height, r.depth * 0.5 + 0.01), v(0, 0, r.depth * 0.5)] }[name] as [THREE.Vector3, THREE.Vector3]
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.camera.position.copy(at); this.controls.target.copy(to); this.controls.update() } else this.flying = { from: this.camera.position.clone(), to: at, lookFrom: this.controls.target.clone(), lookTo: to, t: 0 }
    this.dirty = true
  }
  private ray(x: number, y: number) { const b = this.canvas.getBoundingClientRect(), c = new THREE.Raycaster(); c.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2), this.camera); return c }
  pick(x: number, y: number): Picked | undefined {
    const c = this.ray(x, y), hit = c.intersectObjects([this.lights, ...this.objects.values()], true).find((h) => h.object.userData.picked)
    // A light is small on the screen: one near the pointer counts too.
    let near: { id: string; d: number } | undefined
    for (const l of this.lamps.values()) { const p = l.root.position.clone().project(this.camera), b = this.canvas.getBoundingClientRect(), d = Math.hypot(((p.x + 1) / 2) * b.width + b.left - x, ((1 - p.y) / 2) * b.height + b.top - y); if (p.z < 1 && d < 18 && d < (near?.d ?? Infinity)) near = { id: l.fixture.id, d } }
    const direct = hit?.object.userData.picked as Picked | undefined
    return direct?.kind === 'light' ? direct : near ? { kind: 'light', id: near.id } : direct
  }
  /**
   * Where the pointer takes something that is at this place, at the same height. Seen from about its own height a level plane is only a line,
   * so there the pointer moves it sideways, and down is nearer to you.
   */
  over(x: number, y: number, at: { x: number; y: number; z: number }): { x: number; y: number } | undefined {
    const ray = this.ray(x, y).ray, spot = new THREE.Vector3(at.x, at.z, at.y), back = this.camera.position.clone().sub(spot), steep = Math.abs(back.y) / Math.max(0.001, back.length())
    if (steep > 0.26) { const p = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -at.z), new THREE.Vector3()); return p ? { x: p.x, y: p.z } : undefined }
    this.camera.getWorldDirection(back).setY(0).normalize().negate()
    const p = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(back, spot), new THREE.Vector3())
    return p ? { x: p.x + back.x * (at.z - p.y) * 3, y: p.z + back.z * (at.z - p.y) * 3 } : undefined
  }
  /** Going up and down: the height at a place. */
  heightAt(x: number, y: number, at: { x: number; y: number }): number | undefined { const n = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize(), p = this.ray(x, y).ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(at.x, 0, at.y)), new THREE.Vector3()); return p?.y }
  /** Where something is on the page, for tests and for moving it. */
  where(p: Picked): { x: number; y: number } | undefined { const o = p.kind === 'light' ? this.lamps.get(p.id)?.root : this.objects.get(p.id); if (!o) return undefined; const v = o.position.clone().project(this.camera), b = this.canvas.getBoundingClientRect(); return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height } }
  choose(p: Picked | undefined) {
    this.chosen = p; this.dirty = true
    this.outline?.traverse((x) => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); (x.material as THREE.Material).dispose() } }); this.outline?.removeFromParent(); this.outline = undefined
    // A thing gets a frame around it, so its own colour can still be seen; a light glows.
    const thing = p?.kind === 'object' ? this.room?.objects.find((o) => o.id === p.id) : undefined
    if (thing) { this.outline = this.edges(thing); this.objects.get(thing.id)!.add(this.outline) }
    this.lights.traverse((x) => { const own = x.userData.picked as Picked | undefined, u = x instanceof THREE.Mesh && (x.material as THREE.ShaderMaterial).uniforms; if (u && u.chosen) u.chosen.value = p && own?.id === p.id && own.kind === p.kind ? 1 : 0 })
  }

  // ---------------------------------------------------------------- light

  private put(apex: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, angle: number, lens: number, light: THREE.Color, power: number, o: { soft?: boolean; gobo?: number; turn?: number; air?: number } = {}) {
    if (this.count >= MOST_BEAMS || power * Math.max(light.r, light.g, light.b) < 0.002) return
    const tangent = Math.tan(Math.min(74, angle / 2) * RAD), from = lens / tangent, i = this.count++ * TEXELS * 4
    this.data.set([apex.x - dir.x * from, apex.y - dir.y * from, apex.z - dir.z * from, tangent, dir.x, dir.y, dir.z, from, light.r * power, light.g * power, light.b * power, o.soft ? 1 : 0, o.gobo ?? 0, o.turn ?? 0, o.air ?? 1, from + 28, up.x, up.y, up.z, 0], i)
  }
  /** Brightness in the middle of a beam: more watts and a tighter beam are brighter. Evened out, as the eye and a screen do. */
  private power(watts: number, angle: number) { return 0.62 * (watts / 100) ** 0.6 * Math.max(0.012, 2 * Math.PI * (1 - Math.cos((Math.min(170, angle) / 2) * RAD))) ** -0.62 }

  private light(l: Lamp, s: Signal, at: number, dt: number, o: Options) {
    const f = l.fixture, fx = effectsOf(f, this.project!.context, s.values), b = l.body, flashing = (speed: number) => (speed <= 0 ? 1 : o.flash ? (strobeOn(speed, at) ? 1 : 0) : 0.6)
    const given = s.colour ?? (s.level > 0 ? lampColour(f) : undefined), run = fx.program, level = (s.level / 100) ** 1.25 * flashing(s.strobe), base = linear(given ?? '#000000')
    // What turns by itself goes on from where it was, whatever its speed becomes.
    l.gobo += fx.goboSpin * 0.8 * dt; l.cycle += Math.abs(fx.goboCycle) * 3 * dt; l.prism += (fx.prism?.spin ?? 0) * 0.7 * dt; l.motor += (fx.motor?.spin ?? 0) * 0.45 * dt; l.laser += (fx.laser?.spin ?? 0) * 0.4 * dt
    const strip = (along: number) => { if (!run) return base.clone().multiplyScalar(level); const c = programColour(run, along, at); return linear(c.colour).multiplyScalar(level * c.level) }
    const white = fx.white * flashing(fx.whiteStrobe), tint = new THREE.Color(1, 0.98, 0.94)
    if (l.front) { const list = l.front.strips!.value as THREE.Color[]; for (let i = 0; i < b.columns; i++) list[i]!.copy(strip(i / b.columns)); l.front.white!.value = white * 5; l.front.power!.value = b.columns * b.rows > 1 ? 3.2 : 7 }
    const before = this.count, angle = fx.zoom === undefined ? b.beamAngle : b.beamAngle + (b.wideAngle - b.beamAngle) * fx.zoom, forward = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0), lens = new THREE.Vector3()
    if (l.head && l.yoke && l.setup) {
      const to = s.aim ?? l.rest!, was = l.aim, p = l.setup, reach = (now: number, want: number, speed: number, range: number) => { const step = ((speed * dt) / range) * 100; return Math.abs(want - now) <= step ? want : now + Math.sign(want - now) * step }
      l.aim = was && dt > 0 && dt < 0.3 ? { pan: reach(was.pan, to.pan, PAN_SPEED, p.panRange), tilt: reach(was.tilt, to.tilt, TILT_SPEED, p.tiltRange) } : { ...to }
      const yaw = ((l.aim.pan - p.frontPan) / 100) * p.panRange * RAD * (p.panReversed ? -1 : 1), lean = ((l.aim.tilt - 50) / 100) * p.tiltRange * RAD, side = p.mount === 'hanging' ? -1 : 1
      l.yoke.rotation.y = Math.atan2(side * Math.sin(yaw), Math.cos(yaw)); l.head.rotation.x = Math.atan2(-side * Math.cos(lean), Math.sin(lean))
      l.root.updateMatrixWorld(true); const turn = l.head.getWorldQuaternion(new THREE.Quaternion()); forward.applyQuaternion(turn); up.applyQuaternion(turn); l.head.getWorldPosition(lens).addScaledVector(forward, (b.height / 100) * 0.28)
    } else { l.root.updateMatrixWorld(true); const turn = l.root.quaternion; forward.applyQuaternion(turn); up.applyQuaternion(turn); lens.copy(l.root.position).addScaledVector(forward, b.depth / 200) }
    const side = new THREE.Vector3().crossVectors(up, forward), radius = Math.min(b.width, b.height) / 100, soft = b.edge === 'soft', wide = Math.max(0, 1 - angle / 170)
    const gobo = fx.goboCycle ? 1 + (Math.floor(l.cycle) % 7) : GOBOS.indexOf(fx.gobo), turned = (l.gobo + fx.goboTurn) * 2 * Math.PI
    const fanned = (x: number, y: number) => { const d = forward.clone().addScaledVector(side, Math.tan(Math.max(-1.35, Math.min(1.35, x)))).addScaledVector(up, Math.tan(Math.max(-1.35, Math.min(1.35, y)))).normalize(); return { d, u: up.clone().addScaledVector(d, -up.dot(d)).normalize() } }

    if (l.type === 'derby' || (l.type === 'laser' && !fx.laser) || b.beams > 1) {
      const n = b.beams, rows = n > 5 ? 3 : 1, per = Math.ceil(n / rows), spin = (l.motor + (fx.motor?.at ?? 0)) * 2 * Math.PI, power = this.power(b.watts / Math.sqrt(n), angle)
      for (let i = 0; i < n; i++) {
        const r = Math.floor(i / per), x = per > 1 ? ((i % per) / (per - 1) - 0.5) * b.fan * 0.75 * RAD : 0, y = rows > 1 ? (r - 1) * Math.min(24, b.fan * 0.2) * RAD : 0
        const { d, u } = fanned(x + Math.sin(spin + r * 2.1) * 0.24, y + Math.cos(spin * 1.5 + i) * 0.12)
        this.put(lens, d, u, angle, 0.012, strip(i / n), power, { soft })
      }
    } else if (l.type !== 'laser') {
      const split = fx.prism ? b.facets : 1, wideBar = run && b.columns > 5 ? 4 : b.width > 70 ? 3 : 1, power = this.power(b.watts / (split * wideBar) ** 0.7, angle), size = l.head ? radius * 0.3 : radius * 0.42
      for (let i = 0; i < split; i++) {
        const a = (i / split + l.prism) * 2 * Math.PI, out = split > 1 ? angle * 0.72 * RAD : 0, { d, u } = split > 1 ? fanned(Math.cos(a) * out, Math.sin(a) * out) : { d: forward, u: up }
        for (let k = 0; k < wideBar; k++) this.put(wideBar > 1 ? lens.clone().addScaledVector(side, ((k + 0.5) / wideBar - 0.5) * (b.width / 100)) : lens, d, u, split > 1 ? angle * 0.62 : angle, size, strip((k + 0.5) / wideBar), power, { soft, gobo: Math.max(0, gobo), turn: turned, air: 0.35 + 0.65 * wide })
      }
    }
    if (white > 0) this.put(lens, forward, up, Math.max(angle, 90), radius * 0.4, tint, this.power(b.watts, 100) * white * 1.3, { soft: true, air: 0.5 })
    if (fx.flash) this.put(lens, forward, up, 115, 0.05, tint, 1.4 * flashing(fx.flash), { soft: true, air: 0.4 })
    if (fx.laser) {
      const n = 18, turn = l.laser * 2 * Math.PI
      for (let i = 0; i < n; i++) { const a = i * 2.39996 + turn, r = Math.sqrt((i + 0.5) / n) * 32 * RAD, { d, u } = fanned(Math.cos(a) * r, Math.sin(a) * r); this.put(lens, d, u, 0.35, 0.004, linear(fx.laser.colours[i % fx.laser.colours.length] ?? '#FF0000'), 3.4 * flashing(fx.laser.strobe), { air: 2.2 }) }
    }
    if (fx.smoke > 0 && dt > 0) {
      const due = (this.owed.get(f.id) ?? 0) + dt * (6 + 22 * fx.smoke); this.owed.set(f.id, due % 1)
      for (let i = 0; i < Math.floor(due) && this.smoke.length < MOST_PUFFS; i++) { const j = () => (Math.random() - 0.5) * 0.5; this.smoke.push({ at: lens.clone(), speed: forward.clone().multiplyScalar(1.6 + fx.smoke * 2.6).add(new THREE.Vector3(j(), 0.25 + j(), j())), age: 0, life: 2.6 + Math.random() * 2, size: 0.22, colour: base.clone().multiplyScalar(level * 0.5) }) }
      this.thick = Math.min(0.6, this.thick + dt * fx.smoke * 0.12)
    }
    if (this.count > before) this.lit++
    return fx
  }

  private blow(dt: number) {
    const puff = this.puffs.getAttribute('puff') as THREE.BufferAttribute, tone = this.puffs.getAttribute('tone') as THREE.BufferAttribute, around = this.shared.glow!.value as THREE.Color
    this.smoke = this.smoke.filter((p) => (p.age += dt) < p.life)
    this.smoke.forEach((p, i) => {
      p.speed.multiplyScalar(Math.exp(-dt * 1.7)); p.speed.y += dt * 0.12; p.at.addScaledVector(p.speed, dt); p.size += dt * 0.42; p.colour.multiplyScalar(Math.exp(-dt * 0.9))
      puff.setXYZW(i, p.at.x, p.at.y, p.at.z, p.size * 2); const a = Math.min(1, p.age * 5) * (1 - p.age / p.life) * 0.22, grey = 0.05 + (this.shared.ambient!.value as number) * 0.4; tone.setXYZW(i, p.colour.r + around.r * 3 + grey, p.colour.g + around.g * 3 + grey, p.colour.b + around.b * 3 + grey, a)
    })
    puff.needsUpdate = tone.needsUpdate = true; this.puffs.setDrawRange(0, this.smoke.length)
  }

  // ---------------------------------------------------------------- a picture

  resize(width: number, height: number) {
    const ratio = Math.min(devicePixelRatio || 1, [0.7, 1, 1.75][this.quality]!), w = Math.max(2, Math.round(width * ratio)), h = Math.max(2, Math.round(height * ratio)), part = (n: number) => [Math.max(1, Math.ceil(w / n)), Math.max(1, Math.ceil(h / n))] as const
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.target.setSize(w, h); this.air.setSize(...part(2)); this.bloom[0]!.setSize(...part(4)); this.bloom[1]!.setSize(...part(4)); this.bloom[2]!.setSize(...part(12)); this.bloom[3]!.setSize(...part(12))
    this.airUniforms.size!.value.set(...part(2)); this.airUniforms.steps!.value = [8, 11, 16][this.quality]; this.finalMaterial.uniforms.dot1!.value.set(2 / w, 2 / h); this.puffUniforms.tall!.value = part(2)[1] / 2
    this.camera.aspect = width / Math.max(1, height); this.camera.updateProjectionMatrix(); this.dirty = true
  }
  touch() { this.dirty = true }
  /** Draws, unless nothing has changed. `dt` is how much time passed for the show: 0 while it stands still. */
  frame(signal: (f: Fixture) => Signal, at: number, dt: number, real: number, beat: number, o: Options): boolean {
    if (this.flying) {
      const f = this.flying; f.t = Math.min(1, f.t + real / 0.9); const e = 1 - (1 - f.t) ** 3
      this.camera.position.lerpVectors(f.from, f.to, e); this.controls.target.lerpVectors(f.lookFrom, f.lookTo, e); if (f.t === 1) this.flying = undefined; this.dirty = true
    }
    this.controls.update()
    if (!this.dirty && dt === 0) return false
    this.dirty = false; this.count = 0; this.lit = 0
    this.shared.ambient!.value = 0.012 + (o.daylight / this.stopped) * 0.9
    for (const l of this.lamps.values()) this.light(l, signal(l.fixture), at, dt, o)
    // Light that bounced off the room: everything together, faintly.
    const glow = this.shared.glow!.value as THREE.Color; glow.set(0)
    for (let i = 0; i < this.count; i++) { const k = i * TEXELS * 4, spread = Math.min(1, this.data[k + 3]! ** 1.2) * 0.02 + 0.0009; glow.r += this.data[k + 8]! * spread; glow.g += this.data[k + 9]! * spread; glow.b += this.data[k + 10]! * spread }
    this.texture.needsUpdate = true; this.shared.count!.value = this.count; this.cones.instanceCount = this.count
    this.thick *= Math.exp(-dt / 14); this.blow(dt)
    this.airUniforms.haze!.value = (o.haze * 0.5 + this.thick * 0.5) * 1.0; this.airUniforms.time!.value = at
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, one = new THREE.Matrix4()
    for (const p of this.people) { p.visible = o.crowd; if (o.crowd && dt > 0 && !calm) { const home = p.userData.home as number[]; for (let i = 0; i < p.count; i++) { p.getMatrixAt(i, one); one.elements[13] = home[i]! + Math.abs(Math.sin((beat + random(i) * 0.12) * Math.PI)) * 0.05 * (0.3 + random(i + 5)); p.setMatrixAt(i, one) } p.instanceMatrix.needsUpdate = true } }

    const r = this.renderer, draw = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => { this.screen.material = m; r.setRenderTarget(to); r.render(this.screenScene, this.flat) }
    r.setRenderTarget(this.target); r.clear(); r.render(this.scene, this.camera)
    this.airUniforms.back!.value.copy(this.camera.matrixWorld).multiply(this.camera.projectionMatrixInverse)
    r.setRenderTarget(this.air); r.clear(); r.render(this.airScene, this.camera)
    const u = this.bloomMaterial.uniforms, blur = (from: THREE.WebGLRenderTarget, a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, first: boolean) => {
      u.from!.value = from.texture; u.air!.value = this.air.texture; u.first!.value = first ? 1 : 0; u.way!.value.set(1 / a.width, 0); draw(this.bloomMaterial, a)
      u.from!.value = a.texture; u.first!.value = 0; u.way!.value.set(0, 1 / a.height); draw(this.bloomMaterial, b)
    }
    blur(this.target, this.bloom[0]!, this.bloom[1]!, true); blur(this.bloom[1]!, this.bloom[2]!, this.bloom[3]!, false)
    draw(this.finalMaterial, null)
    // A computer that cannot keep up gets a coarser picture instead of a jerky one, and soon when it is very slow: 45 pictures could take half a minute.
    if (dt > 0 && document.visibilityState === 'visible') { this.slow = real > 0.034 ? this.slow + (real > 0.09 ? 6 : 1) : Math.max(0, this.slow - 0.5); if (this.slow > 45 && this.quality > 0) { this.quality--; this.slow = 0; const b = this.canvas.getBoundingClientRect(); this.resize(b.width, b.height) } }
    return true
  }
  dispose() {
    this.controls.dispose(); for (const g of [this.world, this.lights]) g.traverse((x) => { if (x instanceof THREE.Mesh) { x.geometry.dispose(); (x.material as THREE.Material).dispose() } })
    for (const t of [this.target, this.air, ...this.bloom]) t.dispose(); this.texture.dispose(); (this.shared.gobos!.value as THREE.Texture).dispose(); this.renderer.dispose()
  }
}
