import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { TimeOfDay } from '../types.ts';
import { isSoftwareWebGL } from './cinemaPost.ts';

const PuddleReflectorShader = {
  name: 'WetRoadPuddleShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uStrength: { value: 0.72 },
    uTint: { value: new THREE.Color(0xdbe6f2) },
    uWetDarken: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vProjUv;
    varying vec3 vWorldPos;
    void main() {
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPosition.xyz;
      vProjUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uStrength;
    uniform vec3 uTint;
    uniform float uWetDarken;
    varying vec4 vProjUv;
    varying vec3 vWorldPos;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = rot * p * 2.04 + vec2(11.3, 4.7);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec2 xz = vWorldPos.xz;

      // Exclude raised monument steps, curb edges, and hutong outer wings
      if (abs(xz.x) > 80.0 || xz.y < -30.5 || xz.y > 35.5) discard;
      if (abs(xz.x) < 9.2 && xz.y > 7.2 && xz.y < 24.8) discard;
      // Avoid painting water straight over the stone curbstone band between avenue & square
      if (xz.y > -13.35 && xz.y < -12.05) discard;
      // Keep north apron clear of solid gatehouse plinth
      if (abs(xz.x) < 20.0 && xz.y < -30.2) discard;

      // Multi-scale organic puddle mask: slightly broader pools along Chang'an Ave tire lanes
      float onAvenue = smoothstep(-30.5, -28.0, xz.y) * (1.0 - smoothstep(-14.5, -13.3, xz.y));
      float n = fbm(xz * 0.085 + vec2(2.4, -1.3));
      float detail = fbm(xz * 0.28 + vec2(-5.2, 3.1));
      float field = mix(n, detail, 0.32) + onAvenue * 0.11;

      // Damp halo around each puddle basin + crisp mirror inside pool
      float dampMask = smoothstep(0.49, 0.57, field);
      if (dampMask <= 0.005) discard;
      float puddleMask = smoothstep(0.56, 0.66, field);

      // Gentle fading near outer map perimeter
      float edgeFade = (1.0 - smoothstep(66.0, 80.0, abs(xz.x))) * (1.0 - smoothstep(29.0, 35.5, xz.y));
      dampMask *= edgeFade;
      puddleMask *= edgeFade;

      // Subtle breeze ripple distortion inside puddle basins
      float ripX = sin(xz.x * 2.4 + uTime * 1.4 + detail * 6.0) * 0.0038;
      float ripY = cos(xz.y * 2.6 - uTime * 1.15 + n * 5.0) * 0.0038;
      vec4 uv = vProjUv;
      uv.xy += vec2(ripX, ripY) * uv.w * puddleMask;
      vec3 refl = texture2DProj(tDiffuse, uv).rgb;

      // Fresnel grazing boost: looking across wet avenue reflects dramatically like cinema rain shots
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float ndotv = max(viewDir.y, 0.0);
      float fresnel = mix(0.24, 0.96, pow(1.0 - ndotv, 3.2));

      vec3 wetTint = vec3(0.05, 0.06, 0.075);
      vec3 puddleCol = refl * color * uTint;
      vec3 finalCol = mix(wetTint, puddleCol, puddleMask);

      // Puddles mirror brightly via Fresnel; damp rings softly darken asphalt underneath
      float alpha = max(dampMask * uWetDarken * (1.0 - puddleMask * 0.55), puddleMask * fresnel * uStrength);
      gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.88));
    }
  `,
};

export interface WetRoadHandle {
  mesh: Reflector | null;
  setTimeOfDay: (tod: TimeOfDay, blackout: boolean) => void;
  update: (timeSec: number) => void;
  dispose: () => void;
}

/**
 * Adds a real-time half-resolution planar Reflector rain-puddle layer across
 * Chang'an Avenue and the central square so Memorial Hall, Tiananmen Gatehouse,
 * streetlamps, HDR sky, and tanks reflect authentically in organic puddles.
 */
export function createWetRoadPuddles(
  parent: THREE.Object3D,
  renderer: THREE.WebGLRenderer | undefined,
): WetRoadHandle {
  if (!renderer || isSoftwareWebGL(renderer)) {
    return {
      mesh: null,
      setTimeOfDay: () => {},
      update: () => {},
      dispose: () => {},
    };
  }

  const geo = new THREE.PlaneGeometry(168, 68);
  const reflector = new Reflector(geo, {
    clipBias: 0.004,
    textureWidth: 640,
    textureHeight: 360,
    color: 0xffffff,
    multisample: 0,
    shader: PuddleReflectorShader,
  });

  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(0, 0.036, 2);
  reflector.renderOrder = 3;

  const mat = reflector.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;

  parent.add(reflector);

  const setTimeOfDay = (tod: TimeOfDay, blackout: boolean) => {
    if (tod === 'morning') {
      mat.uniforms.uStrength.value = 0.72;
      mat.uniforms.uTint.value.setHex(0xdce6f2);
      mat.uniforms.uWetDarken.value = 0.24;
    } else if (tod === 'dusk') {
      mat.uniforms.uStrength.value = blackout ? 0.52 : 0.84;
      mat.uniforms.uTint.value.setHex(0xf2cfb2);
      mat.uniforms.uWetDarken.value = 0.28;
    } else {
      mat.uniforms.uStrength.value = blackout ? 0.44 : 0.92;
      mat.uniforms.uTint.value.setHex(0xc4d4ec);
      mat.uniforms.uWetDarken.value = 0.32;
    }
  };

  setTimeOfDay('morning', false);

  return {
    mesh: reflector,
    setTimeOfDay,
    update(timeSec: number) {
      mat.uniforms.uTime.value = timeSec;
    },
    dispose() {
      reflector.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
