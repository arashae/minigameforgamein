import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import type { StationIndex } from '../core/types';

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    THREE?: any;
  }
}

export interface Factory3DHandle {
  updatePhases(
    phases: readonly [number, number, number, number],
    overclocked: readonly [boolean, boolean, boolean, boolean],
    broken: readonly [boolean, boolean, boolean, boolean],
    freeCharges: number,
  ): void;
}

interface StationPoint {
  x: number;
  y: number;
}

interface Factory3DLayerProps {
  width: number;
  height: number;
  scale: number;
  points: readonly [StationPoint, StationPoint, StationPoint, StationPoint];
  overclockedStations: ReadonlySet<StationIndex>;
  brokenStations: ReadonlyMap<StationIndex, number>;
  onReadyChange: (ready: boolean) => void;
}

const cl = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const eo = (t: number) => 1 - (1 - t) ** 3;
const bounceOut = (t: number) => {
  const x = cl(t);
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) {
    const k = x - 1.5 / d;
    return n * k * k + 0.75;
  }
  if (x < 2.5 / d) {
    const k = x - 2.25 / d;
    return n * k * k + 0.9375;
  }
  const k = x - 2.625 / d;
  return n * k * k + 0.984375;
};

export const Factory3DLayer = forwardRef<Factory3DHandle, Factory3DLayerProps>(
  function Factory3DLayer(
    { width, height, scale, points, overclockedStations, brokenStations, onReadyChange },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stateRef = useRef({
      phases: [0, 0, 0, 0] as [number, number, number, number],
      oc: [false, false, false, false] as [boolean, boolean, boolean, boolean],
      broken: [false, false, false, false] as [boolean, boolean, boolean, boolean],
      freeCharges: 1,
    });
    const geomRef = useRef({ width, height, scale, points });
    geomRef.current = { width, height, scale, points };

    // Keep initial flags synced when props change outside 60fps loop
    useEffect(() => {
      stateRef.current.oc = [0, 1, 2, 3].map((i) =>
        overclockedStations.has(i as StationIndex),
      ) as [boolean, boolean, boolean, boolean];
      stateRef.current.broken = [0, 1, 2, 3].map((i) =>
        brokenStations.has(i as StationIndex),
      ) as [boolean, boolean, boolean, boolean];
    }, [overclockedStations, brokenStations]);

    useImperativeHandle(ref, () => ({
      updatePhases(phases, oc, broken, freeCharges) {
        stateRef.current.phases[0] = phases[0];
        stateRef.current.phases[1] = phases[1];
        stateRef.current.phases[2] = phases[2];
        stateRef.current.phases[3] = phases[3];
        stateRef.current.oc[0] = oc[0];
        stateRef.current.oc[1] = oc[1];
        stateRef.current.oc[2] = oc[2];
        stateRef.current.oc[3] = oc[3];
        stateRef.current.broken[0] = broken[0];
        stateRef.current.broken[1] = broken[1];
        stateRef.current.broken[2] = broken[2];
        stateRef.current.broken[3] = broken[3];
        stateRef.current.freeCharges = freeCharges;
      },
    }));

    useEffect(() => {
      const THREE = window.THREE;
      const canvas = canvasRef.current;
      if (!THREE || !canvas) {
        onReadyChange(false);
        return;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let renderer: any;
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: 'default',
        });
      } catch {
        onReadyChange(false);
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;

      const scene = new THREE.Scene();
      const cam = new THREE.OrthographicCamera(0, width, height, 0, -3000, 3000);

      // Lightweight procedural studio lighting environment
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x46424a);
      [
        [0, 7, 0, 9, 0.3, 9, 4],
        [7, 2, 3, 0.3, 5, 5, 3],
        [-7, 2, -2, 0.3, 5, 5, 2],
      ].forEach((a) => {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(a[3], a[4], a[5]),
          new THREE.MeshBasicMaterial(),
        );
        m.material.color.setRGB(a[6], a[6], a[6]);
        m.position.set(a[0], a[1], a[2]);
        envScene.add(m);
      });
      const envRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = envRT.texture;
      pmrem.dispose();
      envScene.traverse((obj: any) => {
        obj.geometry?.dispose?.();
        obj.material?.dispose?.();
      });

      scene.add(new THREE.HemisphereLight(0xffffff, 0x998088, 0.6));
      const dl = new THREE.DirectionalLight(0xffffff, 1.55);
      dl.position.set(-3, 6, 6);
      scene.add(dl);

      // Calibrated Gamein 8 brand palette materials
      const M = (c: number, o: Record<string, unknown> = {}) =>
        new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0, ...o });
      const tom = new THREE.MeshPhysicalMaterial({
        color: 0xc50032,
        roughness: 0.28,
        clearcoat: 1,
        clearcoatRoughness: 0.12,
      });
      const pur = new THREE.MeshPhysicalMaterial({
        color: 0xa10f24,
        roughness: 0.42,
        clearcoat: 0.6,
      });
      const leaf = M(0x3f7d2a, { roughness: 0.6 });
      const soil = M(0x4a3020, { roughness: 0.95 });
      const steel = M(0xd8dce1, { metalness: 0.92, roughness: 0.22, side: THREE.DoubleSide });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const mk = (geo: any, mat: any, pos?: [number, number, number]) => {
        const mesh = new THREE.Mesh(geo, mat);
        if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
        return mesh;
      };

      const makeBolt = () => {
        const sh = new THREE.Shape();
        [
          [0.3, 1],
          [-0.45, -0.1],
          [-0.05, -0.1],
          [-0.3, -1],
          [0.45, 0.15],
          [0.05, 0.15],
          [0.45, 1],
        ].forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
        const g = new THREE.ExtrudeGeometry(sh, {
          depth: 0.3,
          bevelEnabled: true,
          bevelSize: 0.05,
          bevelThickness: 0.05,
          bevelSegments: 2,
        });
        g.center();
        return mk(
          g,
          new THREE.MeshStandardMaterial({
            color: 0xffd75e,
            emissive: 0xaa6600,
            emissiveIntensity: 0.45,
            metalness: 0.5,
            roughness: 0.25,
          }),
        );
      };

      // Station 0: Source — tomato rising from soil with leaves
      const makeSrc = () => {
        const g = new THREE.Group();
        const mound = mk(new THREE.SphereGeometry(1, 32, 16), soil, [0, -0.1, 0]);
        mound.scale.set(1.45, 0.42, 1.45);
        g.add(mound);

        const t = new THREE.Group();
        const body = mk(new THREE.SphereGeometry(0.62, 36, 24), tom);
        body.scale.y = 0.88;
        t.add(body);
        for (let i = 0; i < 6; i++) {
          const pv = new THREE.Group();
          pv.rotation.y = (i * Math.PI) / 3;
          const lf = mk(new THREE.ConeGeometry(0.11, 0.46, 8), leaf, [0.2, 0.52, 0]);
          lf.rotation.z = -1.25;
          lf.scale.z = 0.35;
          pv.add(lf);
          t.add(pv);
        }
        t.add(mk(new THREE.CylinderGeometry(0.035, 0.05, 0.22, 8), leaf, [0, 0.62, 0]));
        g.add(t);

        return {
          g,
          u(p: number) {
            const idle = p <= 0.001;
            const e = idle ? 0.88 : ease(cl(p / 0.55));
            t.position.y = lerp(-0.55, 0.6, e);
            t.rotation.z = idle ? 0 : Math.sin(p * 20) * 0.08 * (1 - e);
            t.scale.setScalar(idle ? 1 : Math.max(p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1, 0.001));
            mound.scale.y = idle ? 0.42 : 0.42 * (1 + 0.12 * Math.sin(Math.PI * cl(p / 0.4)));
          },
        };
      };

      // Station 1: Processing — steel press crushing tomato into puree
      const makePro = () => {
        const g = new THREE.Group();
        g.add(
          mk(new THREE.CylinderGeometry(1.05, 0.8, 0.9, 36, 1, true), steel, [0, 0.45, 0]),
          mk(new THREE.CylinderGeometry(0.8, 0.8, 0.06, 36), steel, [0, 0.03, 0]),
        );
        const rim = mk(new THREE.TorusGeometry(1.05, 0.05, 10, 36), steel, [0, 0.9, 0]);
        rim.rotation.x = Math.PI / 2;
        g.add(rim);

        const puree = mk(new THREE.CylinderGeometry(0.95, 0.78, 1, 32), pur);
        g.add(puree);

        const press = new THREE.Group();
        press.add(
          mk(new THREE.CylinderGeometry(0.82, 0.82, 0.14, 32), steel),
          mk(new THREE.CylinderGeometry(0.07, 0.07, 2.0, 10), steel, [0, 1.0, 0]),
        );
        g.add(press);

        const t = new THREE.Group();
        t.add(
          mk(new THREE.SphereGeometry(0.5, 28, 18), tom),
          mk(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 10), leaf, [0, 0.47, 0]),
        );
        g.add(t);

        return {
          g,
          u(p: number) {
            if (p <= 0.001) {
              press.position.y = 1.65;
              t.visible = true;
              t.position.y = 0.56;
              t.scale.set(1, 1, 1);
              puree.visible = true;
              puree.scale.y = 0.22;
              puree.position.y = 0.17;
              return;
            }
            const py =
              p < 0.15
                ? 2.05
                : p < 0.5
                  ? lerp(2.05, 0.2, ease((p - 0.15) / 0.35))
                  : p < 0.8
                    ? lerp(0.2, 2.05, ease((p - 0.5) / 0.3))
                    : 2.05;
            press.position.y = py;
            if (p < 0.5) {
              t.visible = true;
              if (p < 0.15) {
                t.position.y = lerp(2.8, 0.55, eo(p / 0.15));
                t.scale.set(1, 1, 1);
              } else {
                const sy = cl(py - 0.14, 0.06, 1);
                const w = Math.min(1 / Math.sqrt(sy), 1.65);
                t.visible = sy > 0.08;
                t.scale.set(w, sy, w);
                t.position.y = 0.06 + 0.5 * sy;
              }
            } else {
              t.visible = false;
            }
            const h =
              p < 0.3 ? 0 : p < 0.55 ? lerp(0, 0.5, ease((p - 0.3) / 0.25)) : p < 0.9 ? 0.5 : 0.5 * (1 - (p - 0.9) / 0.1);
            puree.visible = h > 0.01;
            puree.scale.y = Math.max(h, 0.01);
            puree.position.y = 0.06 + h / 2;
          },
        };
      };

      // Station 2: Packaging — spinning branded can + puree fill + lid seal
      const makeLabelTex = () => {
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 128;
        const ctx = c.getContext('2d');
        const tex = new THREE.CanvasTexture(c);
        tex.encoding = THREE.sRGBEncoding;
        if (ctx) {
          ctx.fillStyle = '#C50032';
          ctx.fillRect(0, 0, 256, 128);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, 256, 12);
          ctx.fillRect(0, 116, 256, 12);
          ctx.textAlign = 'center';
          ctx.font = '900 34px "Plus Jakarta Sans", Arial, sans-serif';
          ctx.fillText('TOMATO', 128, 60);
          ctx.font = '700 18px "Plus Jakarta Sans", Arial, sans-serif';
          ctx.fillText('PASTE · GAMEIN', 128, 90);
          tex.needsUpdate = true;
        }
        return tex;
      };

      const makePak = () => {
        const g = new THREE.Group();
        const can = new THREE.Group();
        g.add(can);
        can.add(
          mk(new THREE.CylinderGeometry(0.8, 0.8, 1.4, 36, 1, true), steel, [0, 0.7, 0]),
          mk(new THREE.CylinderGeometry(0.8, 0.8, 0.05, 36), steel, [0, 0.025, 0]),
          mk(
            new THREE.CylinderGeometry(0.815, 0.815, 0.8, 36, 1, true),
            new THREE.MeshStandardMaterial({ map: makeLabelTex(), roughness: 0.45, metalness: 0.08 }),
            [0, 0.7, 0],
          ),
        );
        const fill = mk(new THREE.CylinderGeometry(0.76, 0.76, 0.04, 32), pur, [0, 1.1, 0]);
        const rim = mk(new THREE.TorusGeometry(0.8, 0.045, 10, 36), steel, [0, 1.4, 0]);
        rim.rotation.x = Math.PI / 2;
        const lid = mk(new THREE.CylinderGeometry(0.82, 0.82, 0.08, 36), steel);
        const blob = mk(new THREE.SphereGeometry(0.52, 24, 18), pur);
        can.add(fill, rim, lid);
        g.add(blob);

        return {
          g,
          u(p: number) {
            if (p <= 0.001) {
              can.rotation.y = 0.25;
              blob.visible = false;
              fill.visible = true;
              lid.visible = true;
              lid.position.y = 1.46;
              rim.scale.setScalar(1);
              g.scale.setScalar(1);
              return;
            }
            can.rotation.y = p * Math.PI * 2;
            const e = cl((p - 0.2) / 0.3);
            blob.visible = p < 0.5;
            blob.position.y = p < 0.2 ? lerp(3.2, 1.85, eo(p / 0.2)) : lerp(1.85, 1.2, ease(e));
            blob.scale.set(1 + 0.32 * e, 1 - 0.72 * e, 1 + 0.32 * e);
            fill.visible = p >= 0.4;
            lid.visible = p > 0.45;
            lid.position.y = p < 0.45 ? 2.8 : p < 0.7 ? lerp(2.8, 1.46, ease((p - 0.45) / 0.25)) : 1.46;
            rim.scale.setScalar(p > 0.7 && p < 0.8 ? 1 + 0.12 * Math.sin(((p - 0.7) / 0.1) * Math.PI) : 1);
            g.scale.setScalar(Math.max(p > 0.92 ? 1 - (p - 0.92) / 0.08 : 1, 0.001));
          },
        };
      };

      // Station 3: Delivery — box loaded onto maroon truck driving out
      const makeShp = () => {
        const g = new THREE.Group();
        const tr = new THREE.Group();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const mats: any[] = [];
        const tm = (c: number, o: Record<string, unknown> = {}) => {
          const m = M(c, { transparent: true, ...o });
          mats.push(m);
          return m;
        };
        tr.add(
          mk(new THREE.BoxGeometry(1.9, 0.14, 1.1), tm(0xdfe3e8, { metalness: 0.6, roughness: 0.35 }), [-0.35, 0.42, 0]),
          mk(new THREE.BoxGeometry(0.85, 0.8, 1.05), tm(0x72001d, { roughness: 0.35, metalness: 0.25 }), [0.85, 0.65, 0]),
          mk(new THREE.BoxGeometry(0.05, 0.34, 0.85), tm(0x20262c, { roughness: 0.1, metalness: 0.8 }), [1.285, 0.8, 0]),
          mk(new THREE.BoxGeometry(2.8, 0.12, 0.9), tm(0x292929), [0.1, 0.3, 0]),
        );
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const wheels: any[] = [];
        [
          [-0.9, 0.5],
          [-0.9, -0.5],
          [0.95, 0.5],
          [0.95, -0.5],
        ].forEach(([x, z]) => {
          const w = new THREE.Group();
          w.position.set(x, 0.22, z);
          const tire = mk(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 20), tm(0x151515, { roughness: 0.9 }));
          const hub = mk(new THREE.CylinderGeometry(0.11, 0.11, 0.17, 14), tm(0xcfd3d8, { metalness: 0.9, roughness: 0.3 }));
          tire.rotation.x = hub.rotation.x = Math.PI / 2;
          w.add(tire, hub);
          tr.add(w);
          wheels.push(w);
        });
        const bx = mk(new THREE.BoxGeometry(0.7, 0.6, 0.6), tm(0xc29357, { roughness: 0.8 }));
        bx.add(mk(new THREE.BoxGeometry(0.12, 0.605, 0.62), tm(0xeadac0)));
        tr.add(bx);
        const rope = mk(new THREE.CylinderGeometry(0.015, 0.015, 3, 6), M(0x222222));
        g.add(tr, rope);
        let lastX = 0;

        return {
          g,
          u(p: number) {
            if (p <= 0.001) {
              tr.position.x = 0;
              mats.forEach((m) => (m.opacity = 1));
              bx.position.set(-0.35, 0.8, 0);
              bx.rotation.z = 0;
              rope.visible = false;
              lastX = 0;
              return;
            }
            const x = p < 0.5 ? 0 : lerp(0, 3.6, Math.pow((p - 0.5) / 0.5, 2.2));
            let dx = x - lastX;
            lastX = x;
            if (Math.abs(dx) > 1) dx = 0;
            wheels.forEach((w) => (w.rotation.z -= dx / 0.24));
            tr.position.x = x;
            const op = cl(p / 0.08) * (1 - cl((x - 1.4) / 1.8));
            mats.forEach((m) => (m.opacity = op));
            const y = lerp(3.2, 0.8, bounceOut(p / 0.4));
            bx.position.set(-0.35, y, 0);
            bx.rotation.z = Math.sin(p * 30) * 0.1 * (1 - cl(p / 0.4));
            rope.visible = p < 0.38;
            const len = 3.8 - (y + 0.3);
            rope.scale.y = Math.max(len / 3, 0.01);
            rope.position.set(-0.35, y + 0.3 + len / 2, 0);
          },
        };
      };

      const anims = [makeSrc(), makePro(), makePak(), makeShp()];
      const roots = anims.map((a) => {
        const r = new THREE.Group();
        r.rotation.set(0.48, -0.58, 0);
        r.add(a.g);
        const badge = makeBolt();
        badge.scale.setScalar(0.42);
        badge.position.set(1.45, 1.75, 0);
        badge.visible = false;
        r.add(badge);
        r.userData.badge = badge;
        scene.add(r);
        return r;
      });

      let rafId = 0;
      let disposed = false;
      const startTime = performance.now();

      const loop = (now: number) => {
        if (disposed) return;
        rafId = requestAnimationFrame(loop);

        const { width: gw, height: gh, scale: gs, points: gpts } = geomRef.current;
        if (renderer.domElement.width !== Math.round(gw * renderer.getPixelRatio())) {
          renderer.setSize(gw, gh, false);
          cam.right = gw;
          cam.top = gh;
          cam.updateProjectionMatrix();
        }

        const t = (now - startTime) / 1000;
        const st = stateRef.current;
        const modelScale = 19.5 * gs;

        for (let i = 0; i < 4; i++) {
          const pt = gpts[i];
          const root = roots[i];
          root.position.set(pt.x, gh - pt.y - 6 * gs, 0);
          root.scale.setScalar(modelScale);
          anims[i].u(st.broken[i] ? 0 : st.phases[i]);
          const badge = root.userData.badge;
          badge.visible = st.oc[i] && !st.broken[i];
          if (badge.visible) badge.rotation.y = t * 1.9;
        }

        renderer.render(scene, cam);
      };

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        disposed = true;
        cancelAnimationFrame(rafId);
        onReadyChange(false);
      };
      canvas.addEventListener('webglcontextlost', handleContextLost, false);

      renderer.setSize(width, height, false);
      onReadyChange(true);
      rafId = requestAnimationFrame(loop);

      return () => {
        disposed = true;
        cancelAnimationFrame(rafId);
        canvas.removeEventListener('webglcontextlost', handleContextLost, false);
        onReadyChange(false);
        scene.traverse((obj: any) => {
          obj.geometry?.dispose?.();
          const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
          for (const mat of mats) {
            mat.map?.dispose?.();
            mat.dispose?.();
          }
        });
        envRT.dispose();
        renderer.dispose();
        // Free the WebGL slot immediately; mobile browsers cap active contexts (~8).
        renderer.forceContextLoss?.();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[3]"
        style={{ width: `${width}px`, height: `${height}px` }}
      />
    );
  },
);
