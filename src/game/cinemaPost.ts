import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { TimeOfDay } from '../types.ts';

const CinemaGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.28 },
    uGrain: { value: 0.022 },
    uAberration: { value: 0.00055 },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.05 },
    uShadowTint: { value: new THREE.Vector3(0.95, 0.99, 1.04) },
    uHighlightTint: { value: new THREE.Vector3(1.04, 1.01, 0.95) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uAberration;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      // Subtle edge-only chromatic aberration like an anamorphic cinema lens
      vec2 caOff = centered * (dist * uAberration * 2.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + caOff).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - caOff).b;

      // Gentle S-curve contrast around mid-grey in linear space
      col = max(col, vec3(0.0));
      col = pow(col, vec3(uContrast));

      // Split-tone cool misty shadows and warm sunlit highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float hiMask = smoothstep(0.18, 0.85, luma);
      vec3 tint = mix(uShadowTint, uHighlightTint, hiMask);
      col *= tint;

      // Slight saturation control
      col = mix(vec3(luma), col, uSaturation);

      // Soft cinematic lens vignette
      float vig = 1.0 - smoothstep(0.42, 0.94, dist * 1.18) * uVignette;
      col *= vig;

      // Fine animated film grain
      float g = (hash(vUv * vec2(1280.0, 720.0) + fract(uTime) * 19.7) - 0.5) * uGrain;
      col = max(col + vec3(g), vec3(0.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export interface CinemaPostPipeline {
  enabled: boolean;
  setTimeOfDay: (tod: TimeOfDay, blackout: boolean) => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
  render: (timeSec: number) => void;
  setEnabled: (on: boolean) => void;
  dispose: () => void;
}

export function isSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (!dbg) return false;
    const info = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? '').toLowerCase();
    return /swiftshader|llvmpipe|software|mesa offscreen/.test(info);
  } catch {
    return false;
  }
}

/**
 * Full real-time cinema post-processing stack using built-in Three.js 0.170 passes:
 * RenderPass -> UnrealBloomPass -> CinemaGradeShader -> OutputPass (ACES) -> SMAAPass.
 * Uses HalfFloat render targets when supported so HDR highlights bloom smoothly.
 */
export function createCinemaPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): CinemaPostPipeline {
  const isSoftware = isSoftwareWebGL(renderer);
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const w = Math.max(1, Math.floor(size.x));
  const h = Math.max(1, Math.floor(size.y));
  const pr = renderer.getPixelRatio();

  const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w * pr)), Math.max(1, Math.floor(h * pr)), {
    type: renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    samples: 0,
  });

  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.24, 0.48, 0.94);
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(CinemaGradeShader);
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const smaaPass = new SMAAPass(Math.floor(w * pr), Math.floor(h * pr));
  composer.addPass(smaaPass);

  let enabled = !isSoftware;

  const setTimeOfDay = (tod: TimeOfDay, blackout: boolean) => {
    const u = gradePass.uniforms;
    if (tod === 'morning') {
      bloomPass.threshold = 0.95;
      bloomPass.strength = 0.22;
      bloomPass.radius = 0.46;
      u.uVignette.value = 0.24;
      u.uGrain.value = 0.018;
      u.uContrast.value = 1.04;
      u.uSaturation.value = 1.04;
      u.uShadowTint.value.set(0.94, 0.99, 1.05);
      u.uHighlightTint.value.set(1.05, 1.01, 0.94);
    } else if (tod === 'dusk') {
      bloomPass.threshold = 0.88;
      bloomPass.strength = blackout ? 0.16 : 0.30;
      bloomPass.radius = 0.54;
      u.uVignette.value = 0.30;
      u.uGrain.value = 0.022;
      u.uContrast.value = 1.08;
      u.uSaturation.value = 1.1;
      u.uShadowTint.value.set(0.94, 0.92, 1.04);
      u.uHighlightTint.value.set(1.08, 0.98, 0.88);
    } else {
      bloomPass.threshold = blackout ? 0.86 : 0.82;
      bloomPass.strength = blackout ? 0.2 : 0.38;
      bloomPass.radius = 0.6;
      u.uVignette.value = 0.36;
      u.uGrain.value = 0.028;
      u.uContrast.value = 1.09;
      u.uSaturation.value = 1.03;
      u.uShadowTint.value.set(0.9, 0.96, 1.08);
      u.uHighlightTint.value.set(1.06, 0.99, 0.9);
    }
  };

  setTimeOfDay('morning', false);

  return {
    get enabled() {
      return enabled;
    },
    setTimeOfDay,
    setEnabled(on: boolean) {
      enabled = on;
    },
    resize(width: number, height: number, pixelRatio: number) {
      const rw = Math.max(1, Math.floor(width));
      const rh = Math.max(1, Math.floor(height));
      composer.setPixelRatio(pixelRatio);
      composer.setSize(rw, rh);
      bloomPass.resolution.set(rw, rh);
      smaaPass.setSize(Math.floor(rw * pixelRatio), Math.floor(rh * pixelRatio));
    },
    render(timeSec: number) {
      if (!enabled) {
        renderer.render(scene, camera);
        return;
      }
      gradePass.uniforms.uTime.value = timeSec;
      composer.render();
    },
    dispose() {
      rt.dispose();
      bloomPass.dispose();
      composer.dispose();
    },
  };
}
