// ============================================================================
// TRURETURING // LIVE — WEBGL2 3-STRATA COSMIC OBSERVATORY ENGINE (hive-v39)
// Igloo Inc. × Active Theory × KPR × NASA Eyes architecture:
//   STRATUM 1 (地面): Lowered reflective obsidian/alabaster abyss floor (y = -1.35)
//   STRATUM 2 (空中): Suspended orbital Space Station + 8 CNC-etched crystal monoliths (y = 0..4.2)
//   STRATUM 3 (星空): Procedural FBM cosmic nebula sky dome + 3D Truth DAG galaxy canopy (y = 4.5..13.5)
//   POST-FX: Multi-pass Selective GPU Bloom + ACES Filmic + Chromatic Edge + Vignette + Film Grain
// ============================================================================
(function () {
  'use strict';

  const M4 = {
    create: () => new Float32Array(16),
    identity(out) {
      out.fill(0);
      out[0] = out[5] = out[10] = out[15] = 1;
      return out;
    },
    perspective(out, fovy, aspect, near, far, ndcShiftX = 0) {
      const f = 1.0 / Math.tan(fovy * 0.5);
      const nf = 1.0 / (near - far);
      out.fill(0);
      out[0] = f / aspect;
      out[5] = f;
      out[8] = ndcShiftX; // Asymmetrical frustum optical center shift (centers 3D world in open viewport!)
      out[10] = (far + near) * nf;
      out[11] = -1;
      out[14] = 2 * far * near * nf;
      return out;
    },
    lookAt(out, eye, target, up) {
      let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
      let len = Math.hypot(zx, zy, zz) || 1;
      zx /= len; zy /= len; zz /= len;
      let xx = up[1] * zz - up[2] * zy;
      let xy = up[2] * zx - up[0] * zz;
      let xz = up[0] * zy - up[1] * zx;
      len = Math.hypot(xx, xy, xz) || 1;
      xx /= len; xy /= len; xz /= len;
      const yx = zy * xz - zz * xy;
      const yy = zz * xx - zx * xz;
      const yz = zx * xy - zy * xx;
      out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
      out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
      out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
      out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
      out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
      out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
      out[15] = 1;
      return out;
    },
    mul(out, a, b) {
      for (let c = 0; c < 4; c++) {
        const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
        out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
        out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
        out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
      }
      return out;
    },
    compose(out, tx, ty, tz, rx, ry, rz, sx, sy, sz) {
      const cx = Math.cos(rx), sxr = Math.sin(rx);
      const cy = Math.cos(ry), syr = Math.sin(ry);
      const cz = Math.cos(rz), szr = Math.sin(rz);
      out[0] = (cy * cz + syr * sxr * szr) * sx;
      out[1] = (cx * szr) * sx;
      out[2] = (-syr * cz + cy * sxr * szr) * sx;
      out[3] = 0;
      out[4] = (-cy * szr + syr * sxr * cz) * sy;
      out[5] = (cx * cz) * sy;
      out[6] = (syr * szr + cy * sxr * cz) * sy;
      out[7] = 0;
      out[8] = (syr * cx) * sz;
      out[9] = (-sxr) * sz;
      out[10] = (cy * cx) * sz;
      out[11] = 0;
      out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
      return out;
    }
  };

  // ---- Map Truth DAG Coordinates into a 3D Celestial Helical Ring (周天星斗大阵) ----
  // Wraps all 7 named mathematical galaxies + the 360° Foundation Star River cleanly BELOW
  // the Supreme Akasha Eye (y = 6.95) and ABOVE the reflective Ground Abyss (y = -1.35)!
  // Each galaxy is an inclined 3D astronomical spiral disc [az0, wy0, rad0, tiltPitch, tiltRoll]!
  const CELESTIAL_ANCHORS = {
    6: [ 0.00, 3.10, 10.6, 0.56,  0.04], // Observer: rear center cleanly beneath Supreme Akasha Eye's nadir spire
    0: [-0.56, 3.55, 10.8, 0.60,  0.18], // Combinatorics: upper-left orbiting spiral galaxy
    2: [ 0.56, 3.55, 10.8, 0.60, -0.18], // Arith: upper-right orbiting spiral galaxy
    3: [-0.98, 2.55, 10.6, 0.64,  0.22], // ConceptDynamics: mid-left spiral wing
    5: [ 0.98, 2.55, 10.6, 0.64, -0.22], // Weil: mid-right spiral wing
    1: [-1.24, 1.55, 10.2, 0.58,  0.16], // Quantum: lower-left foreground spiral flank
    4: [ 1.24, 1.55, 10.2, 0.58, -0.16]  // Analytic: lower-right foreground spiral flank
  };

  function mapStarToCelestialRing(nx, ny, nz, cid, clusterCenters) {
    const anc = cid != null ? CELESTIAL_ANCHORS[cid] : null;
    if (anc) {
      const cc = clusterCenters?.get(cid);
      const dx = cc ? (nx - cc[0] / 1000) : 0;
      const dy = cc ? (ny - cc[1] / 1000) : 0;
      const dz = cc ? (nz - cc[2] / 1000) : 0;
      const az0 = anc[0], wy0 = anc[1], rad0 = anc[2];
      const tiltP = anc[3] || 0.60, tiltR = anc[4] || 0.0;
      // Galaxy anchor center on the orbital ring
      const sinA = Math.sin(az0), cosA = Math.cos(az0);
      const cx = sinA * rad0;
      const cz = -cosA * rad0 - 0.65;
      // Circular 3D spiral disc coordinates in galaxy local frame (lx, ly, lz)
      const lx0 = dx * 8.2;
      const ly0 = dy * 2.4;
      const lz0 = dz * 8.2;
      // Apply gentle galactic roll (tiltR) + tilt face toward ring center/observer (tiltP)
      const cR = Math.cos(tiltR), sR = Math.sin(tiltR);
      const lx1 = lx0 * cR - ly0 * sR;
      const ly1 = lx0 * sR + ly0 * cR;
      const cP = Math.cos(tiltP), sP = Math.sin(tiltP);
      const ly2 = ly1 * cP + lz0 * sP;
      const lz2 = -ly1 * sP + lz0 * cP;
      // Map local tangent (lx1) + radial (lz2) + vertical (ly2) into world space
      const wx = cx + lx1 * cosA + lz2 * sinA;
      const wy = wy0 + ly2;
      const wz = cz + lx1 * sinA - lz2 * cosA;
      return [wx, wy, wz];
    }
    // Foundations Belt (Other): continuous 360° celestial star river orbiting strictly beneath the Akasha Eye!
    const rawAng = Math.atan2(nx, ny);
    const az = rawAng * 1.12;
    const rad = 10.2 + ((Math.abs(nx * 7.3 + ny * 5.1) % 1) * 2.1) + nz * 2.6;
    const wy = 0.50 + (Math.cos(az) * 0.5 + 0.5) * 3.25 + ny * 0.42;
    return [Math.sin(az) * rad, wy, -Math.cos(az) * rad - 0.55];
  }

  // Map authentic atlas-branched-dag-v5 3D coordinates [-1000..1000] directly beneath the crowning Akasha Eye!
  function mapAtlasToWorld(nx, ny, nz) {
    return [nx * 14, ny * 14, nz * 14];
  }

  // ---- Procedural Architectural Mesh Builder + Sharp Crease Edge Extractor (EdgesGeometry equivalent) ----
  class MeshBuilder {
    constructor() {
      this.verts = [];
      this.faces = [];
    }

    addPolygon(pts, mat = 0) {
      if (pts.length < 3) return;
      const a = pts[0], b = pts[1], c = pts[2];
      const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
      const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      this.faces.push({ pts, n: [nx, ny, nz], mat });
      for (let i = 1; i < pts.length - 1; i++) {
        for (const p of [pts[0], pts[i], pts[i + 1]]) {
          this.verts.push(p[0], p[1], p[2], nx, ny, nz, mat);
        }
      }
    }

    addBox(cx, cy, cz, sx, sy, sz, mat = 0, rotY = 0) {
      const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
      const c = Math.cos(rotY), s = Math.sin(rotY);
      const tf = (x, y, z) => [cx + x * c - z * s, cy + y, cz + x * s + z * c];
      const p000 = tf(-hx, -hy, -hz), p100 = tf(hx, -hy, -hz), p110 = tf(hx, hy, -hz), p010 = tf(-hx, hy, -hz);
      const p001 = tf(-hx, -hy,  hz), p101 = tf(hx, -hy,  hz), p111 = tf(hx, hy,  hz), p011 = tf(-hx, hy,  hz);
      this.addPolygon([p001, p101, p111, p011], mat);
      this.addPolygon([p100, p000, p010, p110], mat);
      this.addPolygon([p011, p111, p110, p010], mat);
      this.addPolygon([p000, p100, p101, p001], mat);
      this.addPolygon([p101, p100, p110, p111], mat);
      this.addPolygon([p000, p001, p011, p010], mat);
    }

    addPrism(cx, yBot, cz, rBot, rTop, height, sides, mat = 0, rotOffset = 0, capTop = true, capBot = true) {
      const bot = [], top = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + rotOffset;
        const ca = Math.cos(a), sa = Math.sin(a);
        bot.push([cx + ca * rBot, yBot, cz + sa * rBot]);
        top.push([cx + ca * rTop, yBot + height, cz + sa * rTop]);
      }
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.addPolygon([bot[j], bot[i], top[i], top[j]], mat);
      }
      if (capTop && rTop > 0.0005) this.addPolygon(top.slice().reverse(), mat);
      if (capBot && rBot > 0.0005) this.addPolygon(bot.slice(), mat);
    }

    addChamferedTerrace(sx, sz, hx, hz, ch, yBot, yTop, mat = 0, undersideTaper = 0) {
      const polyTop = [
        [sx - hx + ch, sz - hz], [sx + hx - ch, sz - hz],
        [sx + hx, sz - hz + ch], [sx + hx, sz + hz - ch],
        [sx + hx - ch, sz + hz], [sx - hx + ch, sz + hz],
        [sx - hx, sz + hz - ch], [sx - hx, sz - hz + ch]
      ];
      const bot = polyTop.map(([x, z]) => [x, yBot, z]);
      const top = polyTop.map(([x, z]) => [x, yTop, z]);
      const n = polyTop.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.addPolygon([bot[j], bot[i], top[i], top[j]], mat);
      }
      this.addPolygon(top.slice().reverse(), mat);
      if (undersideTaper > 0) {
        // Tapered architectural underside hull keel so floating decks feel heavy & monumental in mid-air!
        const keel = polyTop.map(([x, z]) => [
          sx + (x - sx) * 0.62,
          yBot - undersideTaper,
          sz + (z - sz) * 0.62
        ]);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          this.addPolygon([keel[j], keel[i], bot[i], bot[j]], 0);
        }
        this.addPolygon(keel.slice(), 0);
      }
    }

    addOctahedron(cx, cy, cz, rx, ry, rz, mat = 1, rotY = 0) {
      const c = Math.cos(rotY), s = Math.sin(rotY);
      const tf = (x, y, z) => [cx + x * c - z * s, cy + y, cz + x * s + z * c];
      const top = tf(0, ry, 0), bot = tf(0, -ry, 0);
      const eq = [tf(rx, 0, 0), tf(0, 0, rz), tf(-rx, 0, 0), tf(0, 0, -rz)];
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        this.addPolygon([eq[j], eq[i], top], mat);
        this.addPolygon([eq[i], eq[j], bot], mat);
      }
    }

    addTorusRing(cx, cy, cz, majorR, minorR, segs = 32, tubeSegs = 6, tiltX = 0, tiltZ = 0, mat = 2) {
      const cX = Math.cos(tiltX), sX = Math.sin(tiltX);
      const cZ = Math.cos(tiltZ), sZ = Math.sin(tiltZ);
      const ringPt = (u, v) => {
        const cu = Math.cos(u), su = Math.sin(u);
        const cv = Math.cos(v), sv = Math.sin(v);
        const r = majorR + minorR * cv;
        let x = r * cu, y = minorR * sv, z = r * su;
        const y1 = y * cX - z * sX, z1 = y * sX + z * cX;
        const x2 = x * cZ - y1 * sZ, y2 = x * sZ + y1 * cZ;
        return [cx + x2, cy + y2, cz + z1];
      };
      for (let i = 0; i < segs; i++) {
        const u0 = (i / segs) * Math.PI * 2;
        const u1 = ((i + 1) / segs) * Math.PI * 2;
        for (let j = 0; j < tubeSegs; j++) {
          const v0 = (j / tubeSegs) * Math.PI * 2;
          const v1 = ((j + 1) / tubeSegs) * Math.PI * 2;
          this.addPolygon([ringPt(u0, v0), ringPt(u1, v0), ringPt(u1, v1), ringPt(u0, v1)], mat);
        }
      }
    }

    addParabolicDish(cx, cy, cz, radius, depth, segs = 12, rings = 3, tiltX = -0.35, mat = 1) {
      const cX = Math.cos(tiltX), sX = Math.sin(tiltX);
      const tf = (x, y, z) => {
        const y1 = y * cX - z * sX;
        const z1 = y * sX + z * cX;
        return [cx + x, cy + y1, cz + z1];
      };
      for (let r = 0; r < rings; r++) {
        const f0 = r / rings, f1 = (r + 1) / rings;
        const r0 = f0 * radius, r1 = f1 * radius;
        const y0 = f0 * f0 * depth, y1 = f1 * f1 * depth;
        for (let i = 0; i < segs; i++) {
          const a0 = (i / segs) * Math.PI * 2;
          const a1 = ((i + 1) / segs) * Math.PI * 2;
          const p00 = tf(Math.cos(a0) * r0, y0, Math.sin(a0) * r0);
          const p10 = tf(Math.cos(a1) * r0, y0, Math.sin(a1) * r0);
          const p11 = tf(Math.cos(a1) * r1, y1, Math.sin(a1) * r1);
          const p01 = tf(Math.cos(a0) * r1, y1, Math.sin(a0) * r1);
          if (r === 0) this.addPolygon([p00, p11, p01], mat);
          else this.addPolygon([p00, p10, p11, p01], mat);
        }
      }
    }

    build(gl, creaseDeg = 22) {
      const cosThresh = Math.cos((creaseDeg * Math.PI) / 180);
      const qKey = p => `${Math.round(p[0] * 500)},${Math.round(p[1] * 500)},${Math.round(p[2] * 500)}`;
      const edgeMap = new Map();
      for (const f of this.faces) {
        const pts = f.pts;
        const m = pts.length;
        for (let i = 0; i < m; i++) {
          const a = pts[i], b = pts[(i + 1) % m];
          const ka = qKey(a), kb = qKey(b);
          const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
          const prev = edgeMap.get(key);
          if (!prev) {
            edgeMap.set(key, { a, b, n: f.n, mat: f.mat, count: 1, sharp: true });
          } else {
            const dot = prev.n[0] * f.n[0] + prev.n[1] * f.n[1] + prev.n[2] * f.n[2];
            prev.count += 1;
            prev.sharp = dot < cosThresh || prev.mat !== f.mat;
          }
        }
      }
      const edgeVerts = [];
      for (const e of edgeMap.values()) {
        if (e.count === 1 || e.sharp) {
          edgeVerts.push(e.a[0], e.a[1], e.a[2], e.mat, e.b[0], e.b[1], e.b[2], e.mat);
        }
      }
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.verts), gl.STATIC_DRAW);

      const ebo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, ebo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(edgeVerts), gl.STATIC_DRAW);

      return { vbo, vertCount: this.verts.length / 7, ebo, edgeCount: edgeVerts.length / 4 };
    }
  }

  // ---- GLSL ES 3.00 SHADERS ----

  // 0. PROCEDURAL COSMIC NEBULA SKY DOME (STRATUM 3 backdrop — rich astrophysical depth, zero flat black void!)
  const SKY_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 aPos;
  out vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.9999, 1.0);
  }`;

  const SKY_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform float uTheme;       // 0=dark, 1=blueprint, 2=light
  uniform float uTime;
  uniform float uYaw;
  uniform float uPitch;
  uniform float uGalaxyAlpha; // 0.25 (station) .. 1.0 (mix) .. 1.50 (galaxy)
  uniform float uGalaxyBoost; // 0.0 (mix/station) .. 1.0 (cosmos / galaxy focus)
  uniform sampler2D uDensity;
  uniform vec2 uDensityScale;
  uniform bool uShipView;
  uniform vec4 uPatrol;
  uniform float uAspect;
  uniform float uNdcShiftX;
  out vec4 fragColor;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.52;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.05 + vec2(3.1, 1.7);
      a *= 0.50;
    }
    return v;
  }

  void main() {
    vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
    // Parallax sky coordinates locked to camera yaw/pitch
    vec2 skyP = p + vec2(uYaw * 0.45, -uPitch * 0.42);

    if (uTheme > 1.5) {
      // Distinctive 曜白 Background Style: Sunlit Architectural Astrolabe Drafting Gallery
      // (textured warm-cool alabaster drafting paper + diagonal gallery skylight louvers + engraved celestial meridian rings & compass ticks!)
      vec3 topC = vec3(0.906, 0.902, 0.888);
      vec3 midC = vec3(0.876, 0.882, 0.886);
      vec3 botC = vec3(0.828, 0.838, 0.850);
      vec3 col = mix(botC, mix(midC, topC, smoothstep(0.28, 0.94, vUv.y)), smoothstep(0.0, 0.64, vUv.y));

      // Subtle tactile museum fine-paper / mineral plaster micro-texture
      float paperFine = fbm(vUv * vec2(uAspect * 18.0, 18.0)) * 0.022 - 0.011;
      col += vec3(paperFine, paperFine * 0.96, paperFine * 0.88);

      // Soft diagonal museum louver skylight shafts sweeping across the upper-left -> lower-right gallery wall
      float diag = (p.x * 0.72 + p.y * 0.69);
      float shaft1 = exp(-pow((diag + 0.16) * 4.2, 2.0));
      float shaft2 = exp(-pow((diag - 0.24) * 5.0, 2.0));
      float shaft3 = exp(-pow((diag + 0.56) * 5.6, 2.0));
      float skylight = (shaft1 * 0.65 + shaft2 * 0.45 + shaft3 * 0.35) * smoothstep(-0.35, 0.55, p.y);
      col = mix(col, vec3(0.962, 0.960, 0.948), clamp(skylight * 0.52, 0.0, 0.42));

      // Engraved Celestial Astrolabe Meridian Rings + 72° Compass Ticks (locked to optical center behind Akasha Eye + gentle parallax!)
      float optX = -uNdcShiftX * 0.5 * uAspect;
      vec2 astroC = p - vec2(optX - uYaw * 0.08, 0.05 + uPitch * 0.08);
      float aR = length(astroC);
      float aAng = atan(astroC.y, astroC.x);
      float ring1 = exp(-pow((aR - 0.30) / 0.0018, 2.0));
      float ring2 = exp(-pow((aR - 0.45) / 0.0016, 2.0));
      float ring3 = exp(-pow((aR - 0.60) / 0.0020, 2.0));
      float ringDash = exp(-pow((aR - 0.525) / 0.0015, 2.0)) * step(0.45, fract(aAng * 12.0 / 6.28318 + uTime * 0.006));
      // 72 fine compass ticks between ring2 & ring3 + 12 cardinal ticks
      float tick72 = step(0.965, abs(cos(aAng * 36.0))) * step(abs(aR - 0.475), 0.014);
      float tick12 = step(0.992, abs(cos(aAng * 6.0))) * step(abs(aR - 0.485), 0.028);
      // Hairline celestial zenith & equator drafting axes
      float axisH = exp(-pow(astroC.y / 0.0012, 2.0)) * smoothstep(0.08, 0.22, aR) * (1.0 - smoothstep(0.64, 0.84, aR));
      float axisV = exp(-pow(astroC.x / 0.0012, 2.0)) * smoothstep(0.08, 0.22, aR) * (1.0 - smoothstep(0.62, 0.78, aR));
      // Subtle Swiss architectural drafting dot-matrix grid
      vec2 dCell = fract(vUv * vec2(uAspect * 26.0, 26.0)) - 0.5;
      float dDot = smoothstep(0.09, 0.02, length(dCell)) * 0.065;

      vec3 inkSlate = vec3(0.32, 0.42, 0.52);
      vec3 inkGold  = vec3(0.64, 0.48, 0.24);
      float engSlate = clamp((ring1 * 0.16 + ring2 * 0.18 + ring3 * 0.13 + tick72 * 0.14 + axisH * 0.11 + axisV * 0.11 + dDot), 0.0, 0.34);
      float engGold  = clamp((ringDash * 0.16 + tick12 * 0.22), 0.0, 0.28);
      col = mix(col, inkSlate, engSlate);
      col = mix(col, inkGold,  engGold);

      // Serene pure-white-ivory crown halo directly behind Akasha Eye
      vec2 eyeHaloP = p - vec2(optX, mix(0.24, 0.27, uGalaxyBoost));
      float eyeWhite = exp(-dot(eyeHaloP * vec2(1.7, 2.1), eyeHaloP * vec2(1.7, 2.1)) * 14.0);
      col = mix(col, vec3(0.968, 0.966, 0.958), eyeWhite * (0.50 + uGalaxyBoost * 0.14));
      fragColor = vec4(col, 1.0);
      return;
    }

    // Clean, calm, high-contrast backdrop: pure CRT pitch-black in Matrix | scientific obsidian in Holo!
    vec3 deepAbyss = uTheme > 0.5 ? vec3(0.000, 0.002, 0.001) : vec3(0.011, 0.016, 0.026);
    vec3 zenithTone = uTheme > 0.5 ? vec3(0.000, 0.006, 0.002) : vec3(0.016, 0.024, 0.039);
    vec3 horizonMist = uTheme > 0.5 ? vec3(0.000, 0.016, 0.006) : vec3(0.020, 0.032, 0.052);
    vec3 col = mix(deepAbyss, zenithTone, smoothstep(0.08, 0.88, vUv.y));
    col = mix(col, horizonMist, exp(-pow((vUv.y - 0.48) * 2.8, 2.0)) * (0.48 * (1.0 - uGalaxyBoost * 0.72)));

    // Ultra-quiet cosmic depth gradient (restrained so real DAG nodes & Matrix phosphor pop crisply!)
    float n1 = fbm(skyP * 1.85 + vec2(uTime * 0.003, 0.0));
    vec3 depthTint = uTheme > 0.5 ? vec3(0.000, 0.028, 0.010) : vec3(0.024, 0.048, 0.084);
    col += depthTint * (n1 * 0.22) * smoothstep(0.15, 0.85, vUv.y) * (1.0 - uGalaxyBoost * 0.45);
    if (uTheme < .5) {
      // Depth in the existing sky pass. No extra landmark or particle IDs.
      float cx = p.x + .5*uAspect*uNdcShiftX;
      vec2 field = skyP * vec2(3.4, 6.4);
      float cloud = fbm(field + 3.2*n1);
      float dust = fbm(field*4.8 + 3.1*cloud);
      float wisp = noise(field*26.0+4.5*dust);
      float gas = max(0., .85*cloud+.44*dust+.13*wisp-.35);
      float axis = p.y + .33*cx - .15 + .26*(n1-.5) + .14*(cloud-.5) + .035*(dust-.5);
      float veil = exp(-abs(axis)*13.);
      float lane = exp(-abs(axis-.039)*43.) * smoothstep(.24,.70,dust);
      vec3 scatter = mix(vec3(.108,.18,.32),vec3(.12,.31,.36),smoothstep(.06,.66,-cx));
      scatter = mix(scatter,vec3(.42,.20,.105),smoothstep(.05,.52,cx));
      col += scatter * gas * (.048+veil*1.04) * (1.-.97*lane) * (1.-.65*uGalaxyBoost);
      // Fine dust in the distant band, below the luminance of data nodes.
      vec2 cell = skyP*87.;
      vec2 seed = floor(cell);
      float magnitude = hash(seed);
      vec2 speck = fract(cell)-.12-.76*vec2(hash(seed+3.),hash(seed+39.));
      float scatterDust = exp(-dot(speck,speck)*184.)*smoothstep(.875,1.,magnitude);
      col += vec3(.62,.73,.92)*scatterDust*(.32+.73*veil)*(1.-.96*uGalaxyBoost);
      // Grazing atmospheric light behind the station's orbital plane.
      float limb = p.y - .007 + .25*cx*cx + .18*(uPitch-.23);
      float distanceFade = exp(-cx*cx*2.1) * (1.-uGalaxyBoost) * (uShipView ? .24 : 1.);
      float haze = exp(-abs(limb)*12.) * (.50 + .56*cloud);
      float ray = exp(-abs(limb)*295.) + .26*exp(-abs(limb)*64.);
      float sun = exp(-abs(cx+.21)*12.6);
      vec3 daylight = mix(vec3(.12,.31,.54),vec3(1.48,.79,.38),sun);
      col += distanceFade * (vec3(.04,.10,.15)*haze + daylight*(ray+.83*sun*exp(-abs(limb)*40.)));
      col += distanceFade * vec3(1.,.75,.46)*exp(-abs(limb)*530.-abs(cx+.21)*37.)*1.7;
      col += vec3(.013,.027,.045)*exp(-cx*cx*7.0-abs(p.y-.10)*4.)*(1.-.62*uGalaxyBoost);
    }
    if (uDensityScale.x > 0.) {
      // Wide and narrow density kernels reveal the actual projected arms.
      // Isolated nodes are below the threshold for either layer.
      vec4 density = texture(uDensity, vUv * uDensityScale);
      float veil = smoothstep(.046, .48, density.r);
      float ridge = smoothstep(.098, .68, density.g);
      vec2 tint = clamp(density.ba / max(.001, density.r), 0., 1.);
      vec3 mist = mix(vec3(.016,.107,.154), vec3(.114,.044,.149), tint.x);
      vec3 core = mix(vec3(.058,.131,.16), vec3(.15,.088,.043), tint.y);
      float strand = noise(skyP * vec2(28.,47.) + n1*4.);
      float grain = .52 + .72*strand + .32*n1;
      vec3 glow = (.62*veil*mist + .47*ridge*core) * grain;
      if (uShipView) {
        // Narrow ridges follow the projected DAG. Limit diffuse light at close range.
        float dust = .012*veil + .068*smoothstep(.045,.55,density.g);
        glow = mix(vec3(.76,.84,.88),vec3(.96,.89,.76),tint.y) * dust * (.64+.44*strand);
      }
      if (uTheme > .5) glow = vec3(.04,.59,.29)*glow.g;
      col += glow * mix(.34, 1., uGalaxyBoost) * min(1., uGalaxyAlpha);
    }

    // Light scattered below the patrol vessel, anchored to its projected lamp.
    if (uPatrol.z > 0.) {
      vec2 q=(p-uPatrol.xy)/uPatrol.z;
      float down=max(0.,-q.y);
      float spread=.09+.21*down;
      float shaft=exp(-q.x*q.x/(spread*spread))*smoothstep(-.3,.4,-q.y)*exp(-down*.82);
      float rim=exp(-dot(q,q)*.65);
      float dust=.83+.4*n1;
      vec3 ice=uTheme>.5 ? vec3(.14,.96,.55) : vec3(.38,.78,.96);
      vec3 key=uTheme>.5 ? ice : vec3(1.,.84,.57);
      float line=exp(-abs(q.x)*62.)*exp(-down*.92)*smoothstep(.0,.22,-q.y);
      float flare=exp(-abs(q.y)*94.-abs(q.x)*2.3);
      col+=(ice*(.11*rim+.26*shaft+.16*line)+key*(.36*exp(-dot(q,q)*9.)+.51*flare))*dust*uPatrol.w;
    }

    // Subtle aura strictly behind the crowning Akasha Eye
    vec2 eyeHaloP = p - vec2(uTheme<.5 ? -.5*uAspect*uNdcShiftX : 0., mix(0.24, 0.27, uGalaxyBoost));
    float eyeGlow = exp(-dot(eyeHaloP * vec2(1.75, 2.25), eyeHaloP * vec2(1.75, 2.25)) * 18.0);
    vec3 eyeTint = uTheme > 0.5 ? vec3(0.03, 0.14, 0.05) : vec3(0.14, 0.10, 0.045);
    col += eyeTint * eyeGlow * (0.14 + uGalaxyBoost * 0.08);
    if (uTheme < .5 && !uShipView) {
      col += vec3(.154,.072,.023)*eyeGlow*(.86+.23*n1);
    }

    fragColor = vec4(col, 1.0);
  }`;

  // 1. LOWERED REFLECTIVE OBSIDIAN / ALABASTER ABYSS FLOOR (STRATUM 1: 地面 y = -1.35)
  const FLOOR_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  uniform mat4 uViewProj;
  out vec3 vWorldPos;
  void main() {
    vWorldPos = aPos;
    gl_Position = uViewProj * vec4(aPos, 1.0);
  }`;

  const FLOOR_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  uniform vec3 uCamPos;
  uniform vec3 uFogColor;
  uniform vec3 uFloorColor;
  uniform vec4 uSurveyPlane;
  uniform vec3 uGridColor;
  uniform vec3 uLightPos[8];
  uniform vec3 uLightCol[8];
  uniform float uLightPow[8];
  uniform float uTheme;
  uniform float uTime;
  uniform float uStationAlpha;
  uniform float uSonarRadius;
  uniform float uSonarAlpha;
  uniform float uGenesisRadius;
  uniform float uCiLoad;
  out vec4 fragColor;

  float gridFactor(vec2 coord, float scale, float width) {
    vec2 p = coord / scale;
    vec2 g = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.0005));
    float l = min(g.x, g.y);
    return 1.0 - smoothstep(0.0, width, l);
  }

  void main() {
    vec3 P = vWorldPos;
    vec3 N = vec3(0.0, 1.0, 0.0);
    vec3 V = normalize(uCamPos - P);
    float dist = length(P.xz);
    if(uSurveyPlane.w>0.) {
      vec2 uv=P.xz/uSurveyPlane.xy;
      float radius=length(uv);
      float fade=1.-smoothstep(.72,1.17,radius);
      float grid=gridFactor(P.xz,1.55,1.05);
      float arc=abs(fract(radius*5.+.5)-.5)/max(fwidth(radius)*5.,.001);
      float rings=1.-smoothstep(.1,1.1,arc);
      float reflection=exp(-abs(P.x-uSurveyPlane.z)*1.28-abs(P.z+.7)*.41);
      float band=exp(-abs(radius-.87)*19.);
      float sheen=.035+.035*grid+.055*rings+.052*band+.21*reflection;
      fragColor=vec4(uGridColor,sheen*fade*uSurveyPlane.w);
      return;
    }

    // Brushed obsidian micro-roughness texture
    float micro = sin(P.x * 3.1 + P.z * 2.3) * cos(P.x * 1.7 - P.z * 3.9) * 0.5 + 0.5;
    vec3 col = uFloorColor * (0.92 + 0.14 * micro);

    // Anti-aliased orbital ground CAD grid (2m major + subtle 0.5m micro)
    // In Matrix mode, keep the base grid restrained and flare it 3.2x brighter as an outward radar sweep crosses it!
    float majorG = gridFactor(P.xz, 2.0, 1.15);
    float minorG = gridFactor(P.xz, 0.5, 0.85);
    float gridFade = exp(-dist * 0.072);
    float gridMask = (majorG * 0.68 + minorG * 0.16) * gridFade;
    if (uTheme < .5) gridMask *= .36;
    if (uTheme > 0.5 && uTheme < 1.5) {
      float radarR = mod(uTime * 5.2, 26.0);
      float radarPulse = exp(-pow((dist - radarR) / 0.85, 2.0)) * (1.0 - smoothstep(18.0, 26.0, radarR));
      col += uGridColor * gridMask * (0.20 + radarPulse * 0.82);
    } else {
      col = mix(col, uGridColor, gridMask * (uTheme > 1.5 ? 0.34 : 0.28));
    }
    if (uTheme > 1.5) {
      // Soft gallery contact shadow + luminous white-ice ambient reflection sheen under the floating station!
      float aoShadow = exp(-dist * dist * 0.015) * 0.075;
      col *= (1.0 - aoShadow);
      float fresFloor = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      col = mix(col, vec3(0.995, 0.998, 1.0), fresFloor * 0.26 * (1.0 - smoothstep(14.0, 32.0, dist)));
    }

    // Concentric Orbital Foundation Trench Rings on the Ground Plane (r = 9.0, r = 11.4, r = 13.8) + slow pulse ring
    float r1 = (1.0 - smoothstep(0.0, 0.07, abs(dist - 9.0))) * 0.44;
    float rMid = (1.0 - smoothstep(0.0, 0.045, abs(dist - 11.4))) * 0.28;
    float r2 = (1.0 - smoothstep(0.0, 0.055, abs(dist - 13.8))) * 0.22;
    float waveSpeed = 0.052 + uCiLoad * 0.036;
    float waveR = fract(uTime * waveSpeed) * 16.0;
    float rWave = (1.0 - smoothstep(0.0, 0.22, abs(dist - waveR))) * sin(fract(uTime * waveSpeed) * 3.14159) * (0.14 + uCiLoad * 0.14);
    // 8 radial celestial formation azimuth lines across the orbital floor
    float ang = atan(P.z, P.x);
    float radTick = pow(abs(cos(ang * 4.0)), 64.0) * smoothstep(2.5, 5.0, dist) * exp(-dist * 0.075) * 0.26;
    if (uTheme > 1.5) {
      col = mix(col, vec3(0.16, 0.25, 0.34), clamp((r1 + rMid + r2 + radTick) * 0.65, 0.0, 0.55));
      col = mix(col, vec3(0.06, 0.46, 0.44), clamp(rWave * 0.72, 0.0, 0.45));
    } else {
      col += uGridColor * (r1 + rMid + r2 + rWave + radTick) * (uTheme > 0.5 ? 0.92 : 0.72);
    }
    // Blueprint-to-Crystal Genesis Materialization Scan Front on Abyss Floor!
    if (uGenesisRadius < 40.0) {
      float gDist = length(P.xz - vec2(0.0, -0.45));
      float gWave = 1.0 - smoothstep(0.0, 0.55, abs(gDist - uGenesisRadius));
      vec3 gCol = uTheme > 1.5 ? vec3(0.06, 0.44, 0.48) : (uTheme > 0.5 ? vec3(0.16, 1.0, 0.52) : vec3(0.58, 0.92, 1.0));
      if (uTheme > 1.5) col = mix(col, gCol, gWave * 0.75);
      else col += gCol * gWave * 0.95;
    }
    // Interactive 3D Golden-Jade Sonar Wave (✦ 灵识扫频 — purely visual & musical!)
    if (uSonarAlpha > 0.005) {
      float sRing = 1.0 - smoothstep(0.0, 0.42, abs(dist - uSonarRadius));
      float sTrail = exp(-max(0.0, uSonarRadius - dist) * 0.65) * step(dist, uSonarRadius) * 0.28;
      vec3 sonarCol = uTheme > 1.5 ? vec3(0.06, 0.46, 0.44) : (uTheme > 0.5 ? vec3(0.20, 1.0, 0.56) : vec3(0.92, 0.80, 0.48));
      if (uTheme > 1.5) col = mix(col, sonarCol, clamp((sRing * 0.85 + sTrail) * uSonarAlpha, 0.0, 0.85));
      else col += sonarCol * (sRing * 1.15 + sTrail) * uSonarAlpha;
    }

    // Real-time reflective specular bounce pools + Sky-Mirror Nebula & Akasha Crown Reflection!
    float fres = pow(1.0 - max(dot(N, V), 0.0), 2.8);
    if (uTheme < 1.5) {
      float skyBelt = exp(-pow((dist - 10.6) * 0.34, 2.0));
      float nebVar = 0.55 + 0.45 * sin(ang * 3.0 + uTime * 0.08) * cos(ang * 2.0 - 0.6);
      vec3 nebMirror = uTheme > 0.5
        ? mix(vec3(0.06, 0.62, 0.28), vec3(0.28, 0.88, 0.46), 0.5 + 0.5 * sin(ang * 2.0 - 0.8))
        : mix(vec3(0.28, 0.66, 0.78), vec3(0.74, 0.64, 0.44), 0.5 + 0.5 * sin(ang * 2.0 - 0.8));
      col += nebMirror * skyBelt * nebVar * (0.045 + 0.095 * fres);
      float eyeRefl = exp(-dot(P.xz - vec2(0.0, -2.8), P.xz - vec2(0.0, -2.8)) * 0.045);
      col += (uTheme > 0.5 ? vec3(0.18, 0.92, 0.48) : vec3(0.92, 0.80, 0.50)) * eyeRefl * (0.032 + 0.045 * fres);
    }
    for (int i = 0; i < 8; i++) {
      vec3 lp = uLightPos[i];
      float pw = uLightPow[i];
      if (pw <= 0.001) continue;
      vec3 Lvec = lp - P;
      float d2 = dot(Lvec, Lvec) + 1.1;
      vec3 L = normalize(Lvec);
      float att = pw / (1.0 + d2 * 0.18);
      float diff = max(dot(N, L), 0.0);
      vec3 H = normalize(L + V);
      float spec = pow(max(dot(N, H), 0.0), mix(16.0, 44.0, micro));
      if (uTheme > 1.5) {
        float occ = exp(-dot(P.xz - lp.xz, P.xz - lp.xz) * 0.55);
        col *= (1.0 - occ * 0.13);
        col += uLightCol[i] * (diff * att * 0.09);
      } else {
        vec2 delta = P.xz - lp.xz;
        float footprint = exp(-dot(delta,delta)*.85);
        col *= 1.0 - .38 * footprint;
        col += uLightCol[i] * (diff * att * .16 + spec * att * (.48 + .64 * fres));
      }
    }

    float camDist = length(uCamPos - P);
    if (uTheme < .5) {
      float contact = exp(-abs(dist-9.0)*.88);
      col *= vec3(.49,.66,.87)*(1.-.41*contact);
      col += vec3(.023,.044,.093)*fres*exp(-dist*.038);
    }
    float fog = 1.0 - exp(-pow(max(0.0, camDist - 16.0) * 0.042, 1.8));
    float radialFade = smoothstep(16.0, 34.0, dist);
    float alpha = (1.0 - radialFade) * (1.0 - fog * 0.78) * uStationAlpha;
    col = mix(col, uFogColor, clamp(fog * 0.85, 0.0, 0.92));
    if (alpha < 0.004) discard;
    fragColor = vec4(col, alpha);
  }`;

  // 2. 1→99 CNC-ETCHED IRIDESCENT ARCTIC CRYSTAL / BRUSHED TITANIUM PBR SHADER (Igloo × Active Theory!)
  const PBR_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aNorm;
  layout(location=2) in float aMat;
  uniform mat4 uViewProj;
  uniform mat4 uModel;
  uniform float uTime;
  out vec3 vWorldPos;
  out vec3 vLocalPos;
  out vec3 vNorm;
  out float vMat;
  uniform float uTheme;
  void main() {
    vLocalPos = aPos;
    vec3 normal = aNorm;
    vMat = uTheme > .5 && aMat >= 8. ? (aMat == 8. || aMat == 11. ? 1. : 2.) : aMat;
    if (aMat == 6.0) {
      // Analytic radial surface and normal for the book's two-frequency golden breath.
      vec3 q = aPos;
      float t = uTime * 0.72, c = cos(t), s = sin(t), beat = cos(1.618033989 * t);
      float h = length(q.xz), x2 = q.x*q.x, z2 = q.z*q.z;
      float f = 1.0 + 0.18 * (q.z*(3.0*x2-z2)*c - q.x*(x2-3.0*z2)*s + q.y*h*beat);
      vec3 grad = 0.18 * vec3(6.0*q.x*q.z*c - 3.0*(x2-z2)*s, h*beat,
                             3.0*(x2-z2)*c + 6.0*q.x*q.z*s);
      grad.xz += 0.18 * q.y * beat * q.xz / max(h, 0.0001);
      normal = normalize((f + dot(q, grad)) * q - grad);
      vLocalPos = 0.78 * f * q;
    }
    vec4 wp = uModel * vec4(vLocalPos, 1.0);
    vWorldPos = wp.xyz;
    mat3 M = mat3(uModel);
    // Inverse transpose for an orthogonal transform with non-uniform scale.
    vec3 scale2 = vec3(dot(M[0],M[0]),dot(M[1],M[1]),dot(M[2],M[2]));
    vNorm = normalize(M * (normal / max(scale2, vec3(1.e-8))));
    gl_Position = uViewProj * wp;
  }`;

  const PBR_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  in vec3 vLocalPos;
  in vec3 vNorm;
  in float vMat;
  uniform vec3 uCamPos;
  uniform vec3 uAccent;
  uniform vec3 uFogColor;
  uniform float uActive;
  uniform float uRunning;
  uniform float uTheme;
  uniform float uTime;
  uniform float uStationAlpha;
  uniform float uSonarRadius;
  uniform float uSonarAlpha;
  uniform float uGenesisRadius;
  uniform float uCiLoad;
  uniform bool uSurveyHull;
  uniform mat4 uModel;
  // Linear radiance, composited through the station's original HDR / ACES path.
  // 8 optical cut, 9 dark inlay, 10 instrument base, 11 recessed optical plate.
  const vec3 ice = vec3(.36,.73,1.);
  const vec3 sun = vec3(1.,.58,.205);
  const vec3 pale = vec3(1.,.85,.59);

  float sq(float x){return x*x;}
  float lobe(float x, float width){return 1./(1.+sq(x/width));}
  float stroke(float d,float size,float aa){
    return 1.-smoothstep(size,size+max(.00001,aa),abs(d));
  }
  float gridHash(vec2 p){
    vec3 h=fract(p.xyx*vec3(.1031,.103,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }

  // Finite-width sky, sun and illuminated deck. Convolve the narrow sources with
  // the per-finish roughness so a distant glint doesn't become a single white pixel.
  vec3 radiance(vec3 r,float rough){
    float sky=smoothstep(-.05,.95,r.y);
    float arc=r.y-.07+.085*r.x;
    float left=r.x+.45+.21*r.y;
    float right=r.x-.78+.19*r.y;
    float ceiling=r.y-.62-.22*r.x;
    float soft=.008+.08*rough;
    vec3 env=vec3(.014,.024,.044)+vec3(.075,.16,.32)*sky;
    env+=ice*(.47*lobe(arc,.10)+1.4*lobe(arc,soft));
    env+=vec3(.79,.90,1.)*(1.15*lobe(ceiling,soft*1.6)+.35*lobe(ceiling-.14,.14));
    env+=vec3(.78,.88,1.)*(2.25*lobe(left,soft)+.80*lobe(left+.065,soft*.48))*smoothstep(-.52,.22,r.y);
    env+=pale*(1.8*lobe(right,soft)+.49*lobe(right,.19))*smoothstep(-.7,.32,r.y);
    env+=sun*(.98*lobe(r.y+.56,soft))*smoothstep(.0,.9,-r.x);
    float lamp=max(dot(r,normalize(vec3(-.74,.24,-.53))),0.);
    env+=vec3(1.,.70,.37)*(2.*pow(lamp,14.)+6.*pow(lamp,124.));
    return env;
  }

  // Intersect the four sides above and below the diamond waist. Distances are
  // evaluated in object coordinates, so the inner facets rotate with the stone.
  float nextFacet(vec3 p,vec3 d,out vec3 normal){
    vec4 x=vec4(p.x,-p.x,p.z,-p.z);
    vec4 y=vec4(d.x,-d.x,d.z,-d.z);
    vec4 tUp=(.41-x-.5*p.y)/max(y+.5*d.y,vec4(.00001));
    vec4 tDown=(.41-x+.5*p.y)/max(y-.5*d.y,vec4(.00001));
    vec4 t=min(tUp,tDown);
    float dist=min(min(t.x,t.y),min(t.z,t.w));
    vec3 axis=dist==t.x ? vec3(1,0,0) : dist==t.y ? vec3(-1,0,0) :
               dist==t.z ? vec3(0,0,1) : vec3(0,0,-1);
    axis.y=dist==min(min(tUp.x,tUp.y),min(tUp.z,tUp.w)) ? .5 : -.5;
    normal=axis*.89442719;
    return dist;
  }
  vec3 jewel(vec3 n,vec3 v,vec3 env,float f){
    mat3 axes=mat3(uModel);
    vec3 p=vLocalPos*.948;
    vec3 d=normalize(transpose(axes)*refract(-v,n,.626));
    vec3 flux=vec3(1.),sum=vec3(.055,.022,.011);
    for(int i=0;i<3;i++){
      vec3 face;
      float depth=nextFacet(p,d,face);
      vec3 nearPoint=p+clamp(-dot(d,p),0.,depth)*d;
      float axis=length(nearPoint.xz);
      float radial=length(nearPoint);
      // The centre illuminates the pavilion and its longitudinal inclusions.
      sum+=flux*(sun*(.46*lobe(radial,.155)+1.85*lobe(radial,.048))
          +pale*(.63*lobe(axis,.012)+.105*lobe(axis,.055)));
      p+=depth*d;
      float edge=abs(abs(p.x)-abs(p.z));
      float fillet=min(abs(p.y),edge);
      float incidence=abs(dot(d,face));
      vec3 outRay=normalize(axes*reflect(d,face));
      vec3 reflected=radiance(outRay,.18);
      float ridge=lobe(fillet,.005)+.40*lobe(fillet-.027,.002);
      sum+=flux*(reflected*vec3(.45,.22,.052)*(.3+.62*incidence)+sun*ridge*1.28);
      flux*=vec3(.93,.72,.38)*exp(-depth*vec3(.25,.55,.86));
      d=reflect(d,face);
      p-=.0005*face;
    }
    return sum+env*mix(vec3(.095,.075,.052),pale,.75*f);
  }

  vec3 membrane(vec3 n,vec3 v,vec3 env,float f,float pixel){
    vec3 q=normalize(vLocalPos);
    float field=.5-.45*q.y+.25*q.z*(3.*q.x*q.x-q.z*q.z)/max(dot(q.xz,q.xz),.0001);
    float wave=sin(28.*field+q.x*4.+n.z*2.);
    vec3 dye=mix(vec3(.12,.042,.30),vec3(.026,.39,.49),smoothstep(.20,.58,field));
    dye=mix(dye,vec3(.77,.33,.09),smoothstep(.68,.97,field));
    float isoline=stroke(field-.53,.0015,pixel);
    float veil=pow(max(0.,wave),6.)*(1.-smoothstep(.005,.03,pixel));
    vec3 body=dye*(.25+.5*max(0.,dot(n,normalize(vec3(-.5,.6,.45))))+.16*veil);
    vec3 transmitted=radiance(refract(-v,n,.78),.58)*dye;
    float fine=stroke(fract(field*38.+wave*.09)-.5,.014,pixel*11.)*(1.-smoothstep(.002,.011,pixel));
    return body*.69+transmitted*.53+env*(.16+f*.84)+ice*(.52*isoline+.093*veil+.086*fine);
  }

  // Footprint shadows and bounced light under the original pedestal locations.
  vec3 deck(vec3 p,vec3 n,vec3 env,float pixel,float nearMix){
    vec2 at=vec2(abs(p.x),p.z);
    float r=min(min(length(at-vec2(5.45,-2.75)),length(at-vec2(5.85,1.90))),
                min(length(at-vec2(4.25,5.20)),.61*length(at-vec2(0.,-.45))));
    float contact=smoothstep(.68,1.28,r);
    float bounce=lobe(r-.97,.16);
    vec2 uv=p.xz*vec2(1.1,1.65);
    vec2 cell=abs(fract(uv)-.5);
    float gap=.5-max(cell.x,cell.y);
    float variation=gridHash(floor(uv));
    float seam=stroke(gap,.003,pixel*.85)*nearMix;
    float ledge=stroke(gap-.012,.001,pixel*.9)*nearMix;
    float corner=stroke(length(cell-.452),.005,pixel)*nearMix;
    float vent=step(.75,variation)*stroke(cell.x-.31,.085,pixel)*
        stroke(cell.y-.395,.028,pixel)*smoothstep(-.1,.45,sin(uv.x*192.))*nearMix;
    vec3 steel=vec3(.026,.047,.076)*(.92+.16*variation);
    vec3 coat=min(env,vec3(1.05))*(.028+.013*variation);
    vec3 result=(steel+coat)*(1.-.55*seam-.28*vent)+ice*(.029*ledge+.102*corner);
    return (result*(.36+.64*contact)+ice*(.094*bounce+.051*lobe(r-1.01,.012)))*(.55+.45*abs(n.y));
  }

  vec3 finishModel(vec3 n, vec3 v, float pixel){
    vec3 p=vLocalPos;
    float nearMix=1.-smoothstep(.008,.044,pixel);
    float ndv=clamp(dot(n,v),0.,1.);
    float f=pow(1.-ndv,4.);
    float gold=smoothstep(.09,.27,uAccent.r-uAccent.b);
    vec3 R=reflect(-v,n);
    float rough=vMat<.5 ? .87 : (vMat<1.5 || vMat>5.5 ? .10 : .29);
    rough+=.23*(1.-nearMix);
    vec3 env=radiance(R,rough);
    if(vMat>10.5){
      // A recessed second surface gives the window parallax without blending
      // through the back of the hull or requiring a second scene pass.
      mat3 local=transpose(mat3(uModel));
      vec3 ray=normalize(local*refract(-v,n,.64));
      vec3 axis=normalize(local*n);
      vec3 q=p+.19*ray;
      vec3 fibre=abs(q+.26*ray);
      float path=min(fibre.x,min(fibre.z,fibre.y));
      float glow=lobe(path,.027);
      float facet=dot(abs(q),vec3(.82,.58,.62));
      float seam=stroke(fract(facet*6.)-.5,.008,pixel*2.)*nearMix;
      float ticks=stroke(fract((q.y+q.x*.22)*54.)-.5,.105,pixel*12.)*
                  stroke(fract(facet*6.)-.39,.042,pixel*1.3)*nearMix;
      float facing=max(0.,dot(n,normalize(vec3(-.48,.81,.20))));
      float cutoff=smoothstep(-.25,.37,ray.x+.51*ray.z);
      vec3 tint=mix(uAccent*uAccent,ice,.13);
      vec3 reflected=env*mix(ice,vec3(1.),.25+.73*f);
      float glint=lobe(dot(q,axis)+.41*q.y-.63,.032);
      return reflected*(.148+.66*f)+tint*(.055+.084*facing+.17*glow+
        .11*cutoff+.21*seam+.12*ticks+.29*glint+.042*uActive);
    }
    if(vMat>9.5){
      float radius=length(p.xz);
      float ticks=cos(60.*atan(p.z,p.x+.000001));
      float dial=lobe(radius-.46,.004)+lobe(radius-.30,.002);
      float marks=stroke(radius-.413,.018,pixel)*smoothstep(.66,.94,ticks)*nearMix;
      vec3 accent=mix(uAccent,ice,.21);
      return vec3(.018,.026,.038)+env*.056+accent*(.21*dial+.24*marks+.13*lobe(radius,.14));
    }
    if(vMat>8.5)return vec3(.022,.018,.017)+env*pale*.185;
    if(vMat>7.5)return jewel(n,v,env,f);
    if(vMat>5.5)return membrane(n,v,env,f,pixel);

    float key=max(0.,dot(n,normalize(vec3(-.67,.74,.35))));
    float rim=max(0.,dot(n,normalize(vec3(.85,.56,-.5))));
    float level=clamp(vWorldPos.y*.68,0.,1.);
    float ao=mix(.57,1.,level)*mix(.52,1.,smoothstep(-.9,.22,n.y));
    float activity=.06*uActive+.028*uRunning;
    vec3 pigment=pow(max(uAccent,vec3(.01)),vec3(1.65));
    vec3 lamp=mix(mix(pigment,ice,.27),sun,gold);
    if(vMat>2.5 && vMat<4.5){
      float energy=.95+.05*sin(uTime*1.9+vWorldPos.y*2.8);
      if(vMat<3.5){
        vec3 hot=mix(lamp,pale,.11+.36*pow(ndv,3.));
        return mix(lamp,hot,.84)*(1.18+ndv*.97+key*.36+activity*5.)*energy;
      }
      return lamp*(.63+.41*ndv+activity*2.7)+env*.05;
    }
    float grain=sin(dot(p,vec3(142.,894.,178.)))*.024*(1.-smoothstep(.001,.005,pixel));
    if(vMat<.5)return deck(p,n,env,pixel,nearMix);
    if(vMat>1.5 && vMat<2.5){
      vec3 alloy=mix(vec3(.61,.80,.95),vec3(1.,.56,.15),gold);
      float brushed=.83+grain+.014*sin(64.*p.y)*nearMix;
      vec3 base=alloy*(.035+.19*key+.042*rim+activity*.65);
      float seat=1.-smoothstep(.36,.58,vWorldPos.y);
      float profile=1.-.59*seat;
      float radial=length(p.xz);
      float collar=lobe(radial-.56,.012)+.65*lobe(radial-.605,.005);
      return (base+env*mix(alloy,vec3(1.),f*.7)*(.68+.25*f)*brushed)*ao*profile+
          lamp*(.16*collar*seat);
    }
    // Embedded traces are viewed through a second virtual plane behind the face.
    vec3 through=normalize(transpose(mat3(uModel))*refract(-v,n,.72));
    vec3 inner=p+through*.096;
    float path=length(inner.xz)+.34*inner.y;
    float etch=stroke(fract(path*11.)-.5,.006,pixel*3.5)*nearMix;
    float planeDepth=abs(dot(p,normalize(transpose(mat3(uModel))*n)));
    float groove=stroke(fract((inner.x+inner.z)*31.)-.5,.027,pixel*10.)
        *stroke(fract(inner.y*4.)-.5,.13,pixel*4.)*(1.-smoothstep(.003,.012,pixel));
    float line=lobe(fract((inner.y+.08*inner.x)*6.)-.5,.022);
    float caustic=lobe(through.x+inner.y*.6-.35*inner.z,.12);
    float panel=vMat>4.5 ? 1. : 0.;
    float facing=max(0.,dot(n,normalize(vec3(-.23,.35,.77))));
    vec3 body=pigment*(.042+.13*key+.055*rim+.053*facing+activity*.63);
    float pool=lobe(length(inner.xz)-.33,.10)*lobe(inner.y-.2,.65);
    vec3 depth=lamp*(.12*caustic+.09*etch+.062*groove+.19*pool+.033*line*nearMix);
    vec3 coat=mix(ice,pigment,.38);
    vec3 reflected=env*mix(coat,vec3(1.),f)*(.24+.67*f+.045*panel);
    float backdrop=.76+.24*smoothstep(.12,.82,planeDepth);
    return (body+depth+reflected)*ao*backdrop*(uSurveyHull ? 1.18 : 1.);
  }

  out vec4 fragColor;

  void main() {
    vec3 N = normalize(vNorm);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCamPos - vWorldPos);
    float NoV = max(dot(N, V), 0.0);
    float fresnel = pow(1.0 - NoV, 2.8);
    float sharpFresnel = pow(1.0 - NoV, 4.6);

    // 3-Point Arctic Studio Key / Fill / Rim Lighting
    vec3 Lkey = normalize(vec3(-0.56, 0.84, 0.56));
    vec3 Lfill = normalize(vec3(0.78, 0.32, -0.44));
    vec3 Lrim = normalize(vec3(0.05, 0.58, -0.84));
    float diffKey = max(dot(N, Lkey), 0.0);
    float diffFill = max(dot(N, Lfill), 0.0);
    float diffRim = max(dot(N, Lrim), 0.0);
    vec3 Hkey = normalize(Lkey + V);
    vec3 Hrim = normalize(Lrim + V);

    // Procedural CNC micro-panel grooves & subtle brushed metallic sheen (breaks flat plastic polygons!)
    float panelX = smoothstep(0.95, 1.0, abs(sin(vWorldPos.x * 6.5)));
    float panelY = smoothstep(0.95, 1.0, abs(sin(vWorldPos.y * 8.5)));
    float panelZ = smoothstep(0.95, 1.0, abs(sin(vWorldPos.z * 6.5)));
    float seam = clamp((panelX + panelY + panelZ) * 0.35, 0.0, 0.45);
    float brushed = sin(vLocalPos.y * 55.0 + vLocalPos.x * 18.0) * 0.035;

    // Theme-aware Fresnel rim (Observatory aurora | Matrix phosphor emerald | Daylight ink-slate rim)
    vec3 auroraRim = uTheme > 1.5
      ? mix(vec3(0.14, 0.24, 0.34), uAccent, 0.55)
      : (uTheme > 0.5
          ? mix(vec3(0.08, 0.92, 0.44), vec3(0.54, 1.0, 0.72), 0.35 + 0.25 * sin(NoV * 5.0 + vWorldPos.y * 1.6))
          : mix(mix(uAccent, vec3(0.76, 0.88, 1.0), 0.42 + 0.25 * sin(NoV * 5.0 + vWorldPos.y * 1.6)), vec3(0.62, 0.68, 0.98), clamp(fresnel * 0.35, 0.0, 0.35)));

    // Whisper-subtle vertical holographic scan shimmer across crystal faces
    float scanBand = exp(-pow(fract(vWorldPos.y * 0.38 - uTime * 0.16) - 0.5, 2.0) * 90.0) * (uTheme > 0.5 && uTheme < 1.5 ? 0.18 : 0.10);

    float heightAO = mix(uTheme > 1.5 ? 0.72 : 0.60, 1.12, clamp((vWorldPos.y + 0.35) * 0.45, 0.0, 1.0));
    float activeLift = 1.0 + uActive * 0.45 + uRunning * 0.16;

    vec3 col;
    float alpha = uStationAlpha;

    // Compute derivatives before the material branch to keep them defined at edges.
    float pixel = length(fwidth(vLocalPos));
    if (uTheme < .5 && (vMat < 6.5 || vMat > 7.5)) {
      col = finishModel(N, V, pixel);
    } else if (vMat > 6.5) {
      // A pulse follows the arched conduit from its inboard feed to the wing.
      float phase = fract(abs(vLocalPos.x) * .215 - uTime * (.30 + .08 * uRunning));
      float current = pow(1.0 - phase, 7.0);
      col = uAccent * (.28 + .4 * fresnel + 2.6 * current);
      alpha *= .62 + .37 * current;
    } else if (vMat > 5.5) {
      // A continuous colour field follows the three lobes of the breathing surface.
      vec3 q = normalize(vLocalPos);
      float field = 0.5 - 0.45*q.y + 0.25*q.z*(3.0*q.x*q.x-q.z*q.z)/max(dot(q.xz,q.xz),0.0001);
      vec3 shell = mix(vec3(0.15,0.13,0.32),vec3(0.10,0.51,0.55),smoothstep(0.13,0.66,field));
      shell = mix(shell,vec3(0.80,0.57,0.29),smoothstep(0.65,0.95,field));
      if (uTheme > 0.5 && uTheme < 1.5) shell = mix(shell,vec3(0.10,0.57,0.34),0.65);
      col = shell * (0.33 + 0.68*diffKey + 0.25*diffFill);
      col += vec3(0.75,0.90,0.96) * (0.40*pow(max(dot(N,Hkey),0.0),51.0) + 0.40*fresnel);
      float contour = 1.0-smoothstep(0.004,0.011,abs(field-0.53));
      col += mix(shell,vec3(0.67,0.86,0.91),0.60) * contour * 0.45;
    } else if (vMat > 4.5) {
      // Satin folds let the bright titanium creases and thin gold binding read clearly.
      vec3 coat = uTheme > 0.5 && uTheme < 1.5 ? mix(uAccent,vec3(0.10,0.60,0.32),0.65) : uAccent;
      col = coat*(0.18 + 0.40*diffKey + 0.22*diffFill + 0.12*diffRim);
      col += vec3(0.65,0.79,0.91)*(0.36*pow(max(dot(N,Hkey),0.0),54.0) + 0.26*fresnel);
    } else if (vMat > 3.5) {
      // A coloured inlay stays legible in the bloom pass, including its gold centre.
      vec3 inlay = uTheme > 0.5 && uTheme < 1.5 ? mix(uAccent, vec3(0.20, 0.92, 0.50), 0.65) : uAccent;
      col = inlay * (0.88 + 0.14 * NoV + 0.10 * uActive);
    } else if (vMat > 2.5) {
      // Material 3: EMISSIVE INNER QUANTUM CORE (vivid saturated core in Daylight, neon phosphor in Matrix!)
      vec3 coreTint = uTheme > 1.5
        ? mix(uAccent * 0.92, vec3(0.08, 0.22, 0.32), 0.12)
        : (uTheme > 0.5 ? vec3(0.24, 1.0, 0.58) : mix(uAccent, vec3(0.94, 0.99, 1.0), 0.50 + 0.26 * NoV));
      float pulse = 0.92 + 0.08 * sin(uTime * 1.9 + vWorldPos.y * 2.8);
      col = uTheme > 1.5 ? coreTint * (0.95 + uActive * 0.22) : coreTint * (1.45 + uActive * 0.80 + uRunning * 0.32) * pulse;
    } else if (vMat > 1.5) {
      // Material 2: CNC-MACHINED BRUSHED TITANIUM TRIM (crisp dark anodized steel in Daylight!)
      vec3 base = (uTheme > 1.5 ? vec3(0.56, 0.61, 0.68) : (uTheme > 0.5 ? vec3(0.05, 0.22, 0.12) : vec3(0.23, 0.30, 0.39))) + brushed;
      base *= (1.0 - seam * 0.22);
      float specKey = pow(max(dot(N, Hkey), 0.0), 64.0);
      float specRim = pow(max(dot(N, Hrim), 0.0), 26.0);
      vec3 keyCol = uTheme > 1.5 ? vec3(0.98, 0.98, 0.96) : (uTheme > 0.5 ? vec3(0.45, 1.0, 0.68) : vec3(0.86, 0.94, 1.0));
      col = base * (uTheme > 1.5 ? (0.44 + 0.64 * diffKey + 0.14 * diffFill) : (0.28 + 0.74 * diffKey + 0.26 * diffFill)) * heightAO;
      col += keyCol * specKey * (uTheme > 1.5 ? 0.55 : 1.05);
      col += auroraRim * (specRim * (uTheme > 1.5 ? 0.24 : 0.58) + fresnel * (uTheme > 1.5 ? 0.24 : 0.68) * activeLift);
    } else if (vMat > 0.5) {
      // Material 1: SCULPTURAL PORCELAIN (Daylight) | MATRIX PHOSPHOR GLASS (Matrix) | ARCTIC CRYSTAL (Observatory)
      vec3 base = (uTheme > 1.5
        ? mix(vec3(0.76, 0.81, 0.86), vec3(0.98, 0.97, 0.94), diffKey * 0.72 + max(0.0, N.y) * 0.28)
        : (uTheme > 0.5 ? vec3(0.015, 0.075, 0.040) : vec3(0.065, 0.115, 0.185))) + brushed * 0.5;
      float specKey = pow(max(dot(N, Hkey), 0.0), 82.0);
      float specRim = pow(max(dot(N, Hrim), 0.0), 24.0);
      vec3 skyRefl = uTheme > 1.5 ? vec3(1.0, 0.99, 0.97) : (uTheme > 0.5 ? vec3(0.24, 1.0, 0.56) : vec3(0.52, 0.76, 0.96));
      if (uTheme > 1.5) {
        // Frosted Alabaster Crystal + Luminous Pure-White Rim + Fine Activity Fill-Level Band (曜白 · 白光)!
        float frostGrain = fract(sin(dot(floor(vWorldPos.xy * 36.0) + floor(vWorldPos.zy * 36.0), vec2(41.3, 289.1))) * 43758.5) * 0.028;
        vec3 frostedBase = mix(vec3(0.89, 0.92, 0.95), vec3(0.995, 0.997, 1.0), diffKey * 0.65 + max(0.0, N.y) * 0.35) + frostGrain;
        col = frostedBase * (0.76 + 0.26 * diffKey + 0.10 * diffFill) * mix(0.84, 1.06, clamp((vWorldPos.y + 0.35) * 0.45, 0.0, 1.0));
        // Delicate department tint wash + luminous fill-level horizon ring driven by running/active state
        float hNorm = clamp((vLocalPos.y + 0.15) * 0.55, 0.0, 1.0);
        float fillLvl = clamp(0.28 + uRunning * 0.42 + uActive * 0.22, 0.15, 0.92);
        float fillBand = exp(-pow((hNorm - fillLvl) * 18.0, 2.0));
        float fillMask = smoothstep(fillLvl + 0.03, fillLvl - 0.03, hNorm);
        col = mix(col, uAccent, (0.09 + fillMask * 0.10 + uActive * 0.14));
        col = mix(col, mix(uAccent, vec3(1.0), 0.35), fillBand * (0.48 + uActive * 0.30));
        // Pure-white frosted glass Fresnel edge glow (gives airy gallery white-light translucency!)
        col += vec3(1.0, 0.998, 0.995) * (specKey * 0.52 + sharpFresnel * 0.44 + fresnel * 0.20);
        alpha *= 0.92;
      } else {
        col = base * (0.34 + 0.68 * diffKey + 0.34 * diffFill) * heightAO;
        float innerScatter = pow(max(0.0, 1.0 - abs(N.y)), 1.5) * (0.16 + uActive * 0.22 + uRunning * 0.10);
        col += (uTheme > 0.5 ? vec3(0.04, 0.96, 0.34) : uAccent) * (innerScatter + scanBand);
        if (uTheme > 0.5 && uTheme < 1.5) {
          // Procedural Matrix vertical code-rain shimmer flowing down building crystal facades!
          float colIdx = floor((vWorldPos.x * 5.2 + vWorldPos.z * 5.2));
          float colSeed = fract(sin(colIdx * 127.1 + 31.7) * 43758.5453);
          float rowCell = floor(vWorldPos.y * 8.5);
          float headY = 1.0 - fract(uTime * (0.14 + colSeed * 0.26) + colSeed * 7.3);
          float hFac = fract(vWorldPos.y * 0.42);
          float trailDist = fract(hFac - headY);
          float trail = pow(1.0 - trailDist, 3.6) * step(0.22, colSeed);
          float bitOn = step(0.42, fract(sin(colIdx * 19.3 + rowCell * 7.7 + floor(uTime * (2.5 + trail * 8.0))) * 43758.5));
          float glyphMask = bitOn * step(0.18, fract(vWorldPos.x * 5.2 + vWorldPos.z * 5.2)) * step(0.22, fract(vWorldPos.y * 8.5));
          float isHead = step(0.955, 1.0 - trailDist);
          col += vec3(0.0, 1.0, 0.28) * glyphMask * trail * 0.72;
          col += vec3(0.88, 1.0, 0.90) * glyphMask * isHead * 0.95;
        }
        col += skyRefl * specKey * 1.25;
        col += auroraRim * (specRim * .60 + fresnel * .99 * activeLift);
        col += (uTheme > 0.5 ? vec3(0.86, 1.0, 0.90) : vec3(0.96, 0.99, 1.0)) * sharpFresnel * 0.72;
        alpha *= 0.88;
      }
    } else {
      // Material 0: CNC-ETCHED MATTE DECK (Solid architectural stone-slate in Daylight | Pitch obsidian-green in Matrix!)
      vec3 base = (uTheme > 1.5
        ? mix(vec3(0.68, 0.72, 0.77), vec3(0.92, 0.91, 0.88), max(0.0, N.y) * 0.65 + diffKey * 0.35)
        : (uTheme > 0.5 ? vec3(0.012, 0.048, 0.026) : vec3(0.058, 0.082, 0.118))) * (1.0 - seam * 0.24);
      float specKey = pow(max(dot(N, Hkey), 0.0), 26.0);
      col = base * (uTheme > 1.5 ? (0.58 + 0.44 * diffKey + 0.10 * diffFill) : (0.38 + 0.66 * diffKey + 0.25 * diffFill + 0.14 * diffRim)) * heightAO;
      if (uTheme < 1.5) {
        col += (uTheme > 0.5 ? vec3(0.24, 1.0, 0.56) : vec3(0.78, 0.88, 1.0)) * specKey * 0.36;
        col += auroraRim * fresnel * (0.20 + uActive * 0.36);
      } else {
        col = mix(col, vec3(0.14, 0.22, 0.30), fresnel * 0.16);
      }
    }

    if (uGenesisRadius < 40.0) {
      // Blueprint-to-Crystal Holographic Materialization Wave sweeping outward from Lean Core!
      float rScan = length(vWorldPos.xz - vec2(0.0, -0.45));
      float materialized = smoothstep(uGenesisRadius + 0.55, uGenesisRadius - 0.55, rScan);
      float front = exp(-pow((rScan - uGenesisRadius) * 2.2, 2.0));
      vec3 bpCol = uTheme > 1.5 ? vec3(0.12, 0.36, 0.48) : (uTheme > 0.5 ? vec3(0.10, 0.94, 0.48) : vec3(0.32, 0.72, 0.96));
      col = mix(bpCol * (0.28 + 0.65 * fresnel), col, materialized);
      col += mix(uTheme > 0.5 && uTheme < 1.5 ? vec3(0.22, 1.0, 0.58) : vec3(0.55, 0.92, 1.0), vec3(0.98, 0.86, 0.56), 0.38) * front * 1.45;
      alpha *= mix(0.18, 1.0, materialized);
    }

    float camDist = length(uCamPos - vWorldPos);
    float fog = 1.0 - exp(-pow(max(0.0, camDist - 18.0) * 0.032, 1.8));
    col = mix(col, uFogColor, clamp(fog * (uTheme > 1.5 ? 0.36 : 0.68), 0.0, uTheme > 1.5 ? 0.40 : 0.75));
    if (alpha < 0.01) discard;
    fragColor = vec4(col, alpha);
  }`;

  const EDGE_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in float aMat;
  uniform mat4 uViewProj;
  uniform mat4 uModel;
  out float vMat;
  out vec3 vWorldPos;
  void main() {
    vec4 wp = uModel * vec4(aPos, 1.0);
    vWorldPos = wp.xyz;
    vMat = aMat;
    vec4 clip = uViewProj * wp;
    clip.z -= 0.00012 * clip.w;
    gl_Position = clip;
  }`;

  const EDGE_FS = `#version 300 es
  precision highp float;
  in float vMat;
  in vec3 vWorldPos;
  uniform vec3 uAccent;
  uniform vec3 uCamPos;
  uniform float uAlpha;
  uniform float uActive;
  uniform float uTheme;
  uniform float uGenesisRadius;
  out vec4 fragColor;
  void main() {
    vec3 silver = uTheme > 1.5 ? vec3(0.32, 0.42, 0.52) : (uTheme > 0.5 ? vec3(0.05, 1.0, 0.32) : vec3(0.76, 0.88, 0.98));
    vec3 col = vMat > 0.5 ? mix(silver, uAccent, uTheme > 1.5 ? (0.42 + uActive * 0.35) : (uTheme > 0.5 ? 0.20 : 0.52 + uActive * 0.35))
                          : mix(silver, uAccent, uTheme > 1.5 ? (0.24 + uActive * 0.32) : (uTheme > 0.5 ? 0.14 : 0.28 + uActive * 0.42));
    if (vMat > 2.5) col = uTheme > 1.5 ? mix(uAccent, vec3(1.0), 0.25) : (uTheme > 0.5 ? vec3(0.88, 1.0, 0.90) : mix(uAccent, vec3(1.0), 0.62));
    float camDist = length(uCamPos - vWorldPos);
    float fade = clamp(1.22 - camDist * 0.018, 0.32, 1.0);
    float themeBoost = uTheme > 1.5 ? 1.12 : (uTheme > 0.5 ? 1.44 : .072);
    if (uTheme < .5) col=mix(col,vec3(1.,.74,.41),smoothstep(.06,.25,uAccent.r-uAccent.b));
    float a = uAlpha * themeBoost * (vMat > 0.5 ? 1.0 : 0.68) * (1.0 + uActive * 0.65) * fade;
    if (uGenesisRadius < 40.0) {
      float rScan = length(vWorldPos.xz - vec2(0.0, -0.45));
      float unMat = smoothstep(uGenesisRadius - 0.5, uGenesisRadius + 0.5, rScan);
      float front = exp(-pow((rScan - uGenesisRadius) * 2.2, 2.0));
      col = mix(col, uTheme > 0.5 && uTheme < 1.5 ? vec3(0.24, 1.0, 0.58) : vec3(0.54, 0.90, 1.0), unMat * 0.72);
      col += vec3(0.98, 0.88, 0.58) * front * 0.95;
      a = max(a, (0.58 * unMat + 0.95 * front) * fade);
    }
    fragColor = vec4(col, clamp(a, 0.0, 0.96));
  }`;

  const VOL_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aNorm;
  uniform mat4 uViewProj;
  uniform mat4 uModel;
  out vec3 vWorldPos;
  out vec3 vNorm;
  out float vLocalY;
  void main() {
    vLocalY = aPos.y;
    vec4 wp = uModel * vec4(aPos, 1.0);
    vWorldPos = wp.xyz;
    vNorm = normalize(mat3(uModel) * aNorm);
    gl_Position = uViewProj * wp;
  }`;

  const VOL_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  in vec3 vNorm;
  in float vLocalY;
  uniform vec3 uCamPos;
  uniform vec3 uAccent;
  uniform float uStrength;
  out vec4 fragColor;
  void main() {
    vec3 V = normalize(uCamPos - vWorldPos);
    float edge = pow(abs(dot(normalize(vNorm), V)), 1.9);
    float vFade = smoothstep(0.0, 0.15, vLocalY) * pow(max(0.0, 1.0 - vLocalY), 1.55);
    float a = edge * vFade * uStrength;
    if (a < 0.002) discard;
    fragColor = vec4(uAccent * (0.95 + 0.35 * edge), a);
  }`;

  // Same radial expansion for nodes and both ends of every dependency.
  const SURVEY_LENS = `
    uniform vec4 uLens[9];
    float surveyLens(inout vec3 p,int slot) {
      vec4 lens=uLens[slot];
      if(slot==0 || lens.w<=0.) return 0.;
      vec3 delta=p-lens.xyz;
      float k=1./(1.+length(delta)/lens.w);
      p+=delta*(4.*k);
      return k;
    }`;
  const STAR_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aCol;
  layout(location=2) in float aSize;
  layout(location=3) in float aAlpha;
  layout(location=4) in float aSlot;
  layout(location=5) in float aGen;
  uniform mat4 uViewProj;
  uniform float uDpr;
  uniform float uAlphaMul;
  uniform float uTime;
  uniform float uGenesisCut;
  uniform float uGalaxyBoost;
  // Per-galaxy gather transform (slot 0 = no galaxy, slot cid+1 = galaxy cid):
  // p' = pivot + (p - pivot) * scale * stretch + offset, alpha scaled per galaxy.
  uniform vec4 uGather[9];
  uniform vec3 uGatherPivot[9];
  uniform mat3 uGatherBasis[9];
  uniform float uGatherAlpha[9];
  uniform float uTheme;
  uniform float uGrowthDetail[9];
  uniform float uDensityDiameter;
  uniform float uSurveyDepth;
  ${SURVEY_LENS}
  out vec3 vCol;
  out float vAlpha;
  out float vKind;
  out float vSeed;
  out float vHub;
  void main() {
    int gi = clamp(int(aSlot + 0.5), 0, 8);
    vec4 g = uGather[gi];
    // Use the same world transform as the edge endpoints and CPU hit projections.
    vec3 wp = uGatherPivot[gi] + uGatherBasis[gi] * (aPos - uGatherPivot[gi]) * g.w + g.xyz;
    float focus=surveyLens(wp,gi);
    vec4 clip = uViewProj * vec4(wp, 1.0);
    gl_Position = clip;
    float perspective = uSurveyDepth > 0. ? clamp(pow(uSurveyDepth/max(.35,clip.w),1.45),.36,1.95) : 1.;
    // Topological layer reveal during time scrubbing.
    float genMask = aGen < 0.0 ? 1.0 : smoothstep(aGen - 0.04, aGen + 0.06, uGenesisCut);
    if (uDensityDiameter > 0.) {
      float nearField = 1. - smoothstep(3., 9., clip.w);
      gl_PointSize = uDensityDiameter * (clamp(23. / max(1.,clip.w), .64, 1.52) + 2.3*nearField) * sqrt(perspective);
      float weight = mix(.48, 1., aAlpha) * (gi == 8 ? .25 : 1.);
      vAlpha = weight * (1.+1.8*nearField) * genMask * uGatherAlpha[gi] * (1. - .72*uGrowthDetail[gi]);
      if (uSurveyDepth > 0.) {
          gl_PointSize *= .34;
        vAlpha *= .63;
      }
      vCol = vec3(.5+.49*cos(float(gi)*2.4 + aGen*1.8), smoothstep(.4,.98,aGen), 0.);
      vKind = 4.;
      vHub = vSeed = 0.;
      return;
    }
    float genBloom = (aGen >= 0.0 && uGenesisCut < 1.02) ? exp(-pow((uGenesisCut - aGen) * 14.0, 2.0)) : 0.0;
    float isAtlasDisc = step(40.0, aSize);
    float baseSize = isAtlasDisc > 0.5 ? (aSize - 40.0) : aSize;
    float isCloud = (1.0 - isAtlasDisc) * step(18.0, baseSize);
    float isLantern = (1.0 - isAtlasDisc) * step(9.5, baseSize) * (1.0 - isCloud);
    float isNode = (1.0 - isAtlasDisc) * (1.0 - step(9.5, baseSize));
    float discBoost = mix(0.84, 1.10, uGalaxyBoost);
    float nodeSzBoost = aGen < 0.0 ? 1.10 : 1.32;
    float boostSz = isAtlasDisc > 0.5
      ? discBoost
      : mix(1.0, isCloud > 0.5 ? 1.12 : (isLantern > 0.5 ? 1.16 : nodeSzBoost), uGalaxyBoost);
    float boostAl = isAtlasDisc > 0.5
      ? mix(0.88, 1.06, uGalaxyBoost)
      : mix(1.0, isLantern > 0.5 ? 1.04 : 1.0, uGalaxyBoost);
    float depthScale = isAtlasDisc > 0.5
      ? clamp(24.5 / max(12.5, clip.w), 0.78, 1.34)
      : clamp(28.0 / max(9.0, clip.w), 0.76, 2.05);
    float closeBoost = uSurveyDepth > 0. ? .48 : 1.4;
    float pSize = baseSize * boostSz * uDpr * depthScale * (1.+closeBoost*(1.-smoothstep(.5,5.,clip.w)));
    float scaled = pSize * (isCloud > 0.5 ? pow(g.w, 0.55) : pow(g.w, 0.20)) * (1.0 + genBloom * 0.65) * step(0.005, genMask);
    gl_PointSize = min(scaled * perspective, (isCloud > 0.5 ? 140.0 : 28.0) * uDpr);
    vCol = mix(aCol, vec3(1.0, 0.98, 0.90), genBloom * 0.55);
    vAlpha = aAlpha * boostAl * uAlphaMul * uGatherAlpha[gi] * genMask * (1.0 + genBloom * 0.45) * min(1.12,sqrt(perspective));
    // 0 = open proposition, 1 = cluster halo, 2 = conjecture, 3 = DAG or settled proposition.
    vKind = isAtlasDisc > 0.5 ? 3.0 : (isCloud > 0.5 ? 1.0 : (isLantern > 0.5 ? 2.0 : 0.0));
    vSeed = fract(sin(dot(aPos.xy + aPos.z * 0.37, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
    vHub = (isAtlasDisc > 0.5 ? smoothstep(6.2, 8.0, baseSize) : isNode * smoothstep(5.4, 7.6, baseSize));
    // For the magnified galaxy, separate the stars by reducing their diffuse
    // cloud layers before bloom. Compact star cores keep the topology legible.
    float detail = uGrowthDetail[gi];
    if(uLens[0].w>0. && gi>0) {
      float overview = smoothstep(7.,15.,clip.w);
      gl_PointSize *= .68+.23*overview+.94*focus;
      vAlpha *= isCloud>.5 ? .045 : .73+.26*overview+1.26*focus;
      if (isCloud<.5 && vAlpha>0.) {
        float nearStar = 1.-smoothstep(3.,10.,clip.w);
        gl_PointSize = max(gl_PointSize,(1.+nearStar*4.6)*uDpr);
        vAlpha = max(vAlpha, .91*nearStar*uGatherAlpha[gi]);
      }
    }
    vAlpha *= mix(1.0, isCloud > 0.5 ? 0.055 : (isLantern > 0.5 ? 0.38 : 0.80), detail);
    gl_PointSize *= mix(1.0, isCloud > 0.5 ? 0.85 : 0.79, detail);
    if (uSurveyDepth > 0.) {
      // Keep nearby stars distinct as the camera passes through their cloud.
      float local = 1. - smoothstep(.02, .40, abs(clip.w/uSurveyDepth - 1.));
      if (isCloud > .5) {
        vAlpha *= .08;
      } else if (vAlpha > 0.) {
        float closePass = 1. - smoothstep(4.,7.,uSurveyDepth);
        gl_PointSize = clamp(gl_PointSize * (.29 + .055*local + .22*closePass), (1.9+closePass)*uDpr, 10.*uDpr);
        vAlpha = clamp(vAlpha * (.62 + .86*local), .22, .98);
        vCol = mix(vCol, vec3(.80, .90, 1.), .30);
      }
    }
  }`;

  const STAR_FS = `#version 300 es
  precision highp float;
  in vec3 vCol;
  in float vAlpha;
  in float vKind;
  in float vSeed;
  in float vHub;
  uniform float uGalaxyBoost;
  uniform float uTheme;
  uniform float uTime;
  out vec4 fragColor;

  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    if (vKind > 3.5) {
      float wide = .041 * vAlpha * exp(-4.5*r*r);
      float narrow = .092 * vAlpha * exp(-34.*r*r);
      fragColor = vec4(wide, narrow, vCol.xy * wide);
      return;
    }
    if (vKind > 2.5) {
      if (uTheme > 0.5 && uTheme < 1.5) {
        // Matrix Digital Construct Node: sharp phosphor data-diamond/pixel glyph with CRT scan flicker!
        float dia = (abs(d.x) + abs(d.y)) * 2.0;
        float box = max(abs(d.x), abs(d.y)) * 2.0;
        float coreShape = smoothstep(0.88, 0.42, mix(box, dia, 0.52));
        float halo = exp(-r * r * 4.5) * (0.28 + vHub * 0.42);
        float crossGlint = vHub * (
          exp(-abs(d.y) * 34.0) * exp(-abs(d.x) * 4.2) +
          exp(-abs(d.x) * 34.0) * exp(-abs(d.y) * 4.2)
        ) * 0.72;
        float flick = 0.90 + 0.10 * sin(uTime * 6.5 + vSeed * 5.0);
        float alphaOut = clamp(max(coreShape, halo) + crossGlint, 0.0, 1.0);
        vec3 mCol = mix(vCol, vec3(0.86, 1.0, 0.90), smoothstep(0.42, 0.06, box) * (0.36 + vHub * 0.54));
        fragColor = vec4(mCol * flick, alphaOut * clamp(vAlpha, 0.0, 1.0));
        return;
      }
      // Crisp jewel-like dependency-tiered astronomical star (amber-gold 345+ hubs get delicate 4-point star glint!)
      float galaxySoft = uTheme < 0.5 ? 0.68 : 1.0;
      float disc = smoothstep(0.78, 0.34, r) * galaxySoft;
      float softHalo = exp(-r * r * 4.3) * (0.22 + vHub * 0.38);
      float glint = vHub * (
        exp(-abs(d.y) * 32.0) * exp(-abs(d.x) * 4.8) +
        exp(-abs(d.x) * 32.0) * exp(-abs(d.y) * 4.8)
      ) * (uTheme < 0.5 ? 0.28 : 0.62);
      float alphaOut = clamp(max(disc, softHalo) + glint, 0.0, 1.0);
      float rimDark = smoothstep(0.56, 0.84, r) * 0.18;
      float spec = smoothstep(0.36, 0.03, r) * (uTheme < 0.5 ? 0.16 + vHub * 0.26 : 0.34 + vHub * 0.48);
      vec3 observatoryWhite = vec3(0.80, 0.87, 0.96);
      vec3 bodyCol = uTheme > 1.5
        ? mix(mix(vCol, vec3(0.08, 0.14, 0.22), rimDark * 0.35), vec3(1.0, 0.99, 0.96), smoothstep(0.30, 0.02, r) * (0.22 + vHub * 0.38))
        : mix(vCol * (1.0 - rimDark), uTheme < 0.5 ? observatoryWhite : vec3(1.0, 0.99, 0.94), spec);
      fragColor = vec4(bodyCol, alphaOut * clamp(vAlpha, 0.0, 1.0));
    } else if (vKind > 1.5) {
      // Radiant Warm Conjecture Lantern Star with crisp 4-point astronomical diffraction spikes
      float core = exp(-r * r * 11.5);
      float glow = pow(max(0.0, 1.0 - r), 2.4) * 0.42;
      float rayX = exp(-abs(d.y) * 26.0) * exp(-abs(d.x) * 4.5) * 0.58;
      float rayY = exp(-abs(d.x) * 26.0) * exp(-abs(d.y) * 4.5) * 0.58;
      float lum = clamp(core + glow + rayX + rayY, 0.0, 1.0);
      vec3 coreTarget = uTheme > 1.5 ? vec3(0.32, 0.14, 0.02) : vec3(1.0, 0.98, 0.92);
      fragColor = vec4(mix(vCol, coreTarget, core * 0.68), lum * vAlpha);
    } else if (vKind > 0.5) {
      // Ultra-whisper galactic nucleus starlight glow (soft, natural, zero fog!)
      float silk = pow(max(0.0, 1.0 - r * r), 2.8);
      fragColor = vec4(vCol, silk * vAlpha);
    } else {
      // Open ledger proposition
      if (uTheme > 1.5) {
        float inkDot = smoothstep(0.68, 0.22, r) * 0.95;
        fragColor = vec4(vCol, inkDot * clamp(vAlpha, 0.0, 0.90));
      } else {
        float orbDisc = smoothstep(0.72, 0.22, r) * 0.92 + exp(-r * r * 3.8) * 0.24;
        fragColor = vec4(mix(vCol, vec3(0.96, 0.99, 1.0), smoothstep(0.32, 0.06, r) * 0.36), clamp(orbDisc, 0.0, 1.0) * vAlpha);
      }
    }
  }`;

  const DAG_LINE_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec3 aCol;
  layout(location=2) in float aAlpha;
  layout(location=3) in float aSlot;
  layout(location=4) in float aGen;
  uniform mat4 uViewProj;
  uniform mat4 uModel;
  uniform float uAlphaMul;
  uniform float uGenesisCut;
  uniform float uGalaxyBoost;
  uniform float uTheme;
  // Per-galaxy gather transform (slot 0 = no galaxy, slot cid+1 = galaxy cid):
  // p' = pivot + (p - pivot) * scale * stretch + offset, alpha scaled per galaxy.
  uniform vec4 uGather[9];
  uniform vec3 uGatherPivot[9];
  uniform mat3 uGatherBasis[9];
  uniform float uGatherAlpha[9];
  ${SURVEY_LENS}
  out vec3 vCol;
  out float vAlpha;
  void main() {
    int gi = clamp(int(aSlot + 0.5), 0, 8);
    vec4 g = uGather[gi];
    vec3 wp = uGatherPivot[gi] + uGatherBasis[gi] * (aPos - uGatherPivot[gi]) * g.w + g.xyz;
    surveyLens(wp,gi);
    gl_Position = uViewProj * uModel * vec4(wp, 1.0);
    float genMask = aGen < 0.0 ? 1.0 : smoothstep(aGen - 0.03, aGen + 0.06, uGenesisCut);
    float edgeBoost = aGen < 0.0 ? 1.0 : mix(1.0, 1.38, uGalaxyBoost);
    if (uTheme > 1.5) {
      vCol = mix(aCol, vec3(0.06, 0.14, 0.24), aGen < 0.0 ? 0.52 : 0.34);
      vAlpha = aAlpha * edgeBoost * 1.48 * uAlphaMul * uGatherAlpha[gi] * genMask;
    } else {
      vCol = mix(aCol, uTheme > 0.5 ? vec3(0.45, 1.0, 0.68) : vec3(0.88, 0.96, 1.0), (aGen < 0.0 ? 0.0 : 0.16 * uGalaxyBoost));
      vAlpha = aAlpha * edgeBoost * uAlphaMul * uGatherAlpha[gi] * genMask;
    }
  }`;

  const DAG_LINE_FS = `#version 300 es
  precision highp float;
  in vec3 vCol;
  in float vAlpha;
  out vec4 fragColor;
  void main() {
    if (vAlpha < 0.005) discard;
    fragColor = vec4(vCol, clamp(vAlpha, 0.0, 0.85));
  }`;

  const QUAD_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 aPos;
  out vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }`;

  const BRIGHT_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform float uThreshold;
  out vec4 fragColor;
  void main() {
    vec3 c = texture(uTex, vUv).rgb;
    float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float soft = smoothstep(uThreshold, uThreshold + 0.42, lum);
    fragColor = vec4(c * soft, 1.0);
  }`;

  const BLUR_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uTex;
  uniform vec2 uDir;
  out vec4 fragColor;
  void main() {
    vec3 sum = texture(uTex, vUv).rgb * 0.227027;
    sum += texture(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
    sum += texture(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
    sum += texture(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
    sum += texture(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
    fragColor = vec4(sum, 1.0);
  }`;

  // 3D Cylindrical Matrix Code-Rain Curtain Shader (wraps 360° around the entire observatory ONLY in 矩阵 mode!)
  const RAIN_VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aPos;
  layout(location=1) in vec2 aUv;
  uniform mat4 uViewProj;
  out vec2 vUv;
  out float vWorldY;
  void main() {
    vUv = aUv;
    vWorldY = aPos.y;
    gl_Position = uViewProj * vec4(aPos, 1.0);
  }`;

  const RAIN_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  in float vWorldY;
  uniform sampler2D uAtlas;
  uniform float uTime;
  uniform float uAlpha;
  uniform float uGlyphCount;
  out vec4 fragColor;
  float h1(float x) { return fract(sin(x * 127.1 + 31.7) * 43758.5453); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    // Pure 0 / 1 Binary Matrix Construct: cascading binary streams + crisp strobe-flashing 0/1 cells across 360° 3D space!
    float cols = 196.0;
    float rows = 44.0;
    float cx = floor(vUv.x * cols);
    float cy = floor(vUv.y * rows);
    vec2 cellId = vec2(cx, cy);
    vec2 inC = vec2(fract(vUv.x * cols), 1.0 - fract(vUv.y * rows));

    // Layer 1: Cascading vertical 0/1 streams
    float sp = 0.45 + h1(cx * 2.3) * 1.10;
    float headY = 1.0 - fract(uTime * sp * 0.06 + h1(cx * 3.7));
    float dist = fract(vUv.y - headY);
    float activeCol = step(0.36, h1(cx * 1.9));
    float trail = pow(1.0 - dist, 4.2) * activeCol;
    float isHead = step(0.984, 1.0 - dist) * activeCol;

    // Layer 2: Spontaneous crisp 0/1 flashing/blinking cells ("0/1 闪现") scattered across the 3D matrix dome!
    float cellSeed = h2(cellId);
    float flashRate = 1.8 + cellSeed * 4.4;
    float flashWave = pow(max(0.0, sin(uTime * flashRate + cellSeed * 62.83)), 16.0);
    float flashMask = step(0.68, h2(cellId + vec2(17.3, 9.1))) * flashWave;

    // Rapidly flip between 0 and 1 glyphs in the binary atlas as pulses & flashes fire!
    float flipTick = floor(uTime * (2.2 + trail * 9.0 + flashMask * 12.0) + cellSeed * 19.0);
    float gi = floor(h2(cellId + vec2(flipTick * 0.37, flipTick * 0.71)) * uGlyphCount);
    vec2 cellUv = (vec2(mod(gi, 16.0), floor(gi / 16.0)) + inC) / 16.0;
    float g = texture(uAtlas, cellUv).a;

    float fadeY = smoothstep(0.03, 0.22, vUv.y) * (1.0 - smoothstep(0.78, 0.97, vUv.y));
    float bodyLum = trail * 1.15 + flashMask * 1.05;
    float hotLum  = isHead * 1.15 + pow(flashMask, 2.0) * 0.85;
    vec3 col = vec3(0.08, 0.88, 0.36) * g * (0.04 + bodyLum) + vec3(0.84, 1.0, 0.88) * g * hotLum;
    float outA = g * (0.07 + bodyLum * 0.78 + hotLum * 0.92) * fadeY * uAlpha;
    if (outA < 0.008) discard;
    fragColor = vec4(col * fadeY * uAlpha, clamp(outA, 0.0, 0.88));
  }`;

  const COMPOSITE_FS = `#version 300 es
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uScene;
  uniform sampler2D uBloom;
  uniform float uTheme;
  uniform float uTime;
  uniform float uBloomStrength;
  uniform float uExposure;
  out vec4 fragColor;

  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  void main() {
    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    float ca = (uTheme > 1.5 ? 0.0004 : 0.0012) * r2;
    vec3 scene = texture(uScene, vUv).rgb;
    if (uTheme < .5) {
      vec2 px=1./vec2(textureSize(uScene,0));
      vec3 a=texture(uScene,vUv+vec2(px.x,0.)).rgb;
      vec3 b=texture(uScene,vUv-vec2(px.x,0.)).rgb;
      vec3 c=texture(uScene,vUv+vec2(0.,px.y)).rgb;
      vec3 d=texture(uScene,vUv-vec2(0.,px.y)).rgb;
      vec3 lum=vec3(.2126,.7152,.0722);
      vec2 slope=vec2(dot(a-b,lum),dot(c-d,lum));
      float contrast=length(slope);
      // Filter only along continuous edges. A point has no preferred direction.
      vec2 t=vec2(-slope.y,slope.x)/max(contrast,.001)*px*.68;
      vec3 along=.5*(texture(uScene,vUv+t).rgb+texture(uScene,vUv-t).rgb);
      scene=mix(scene,along,.66*smoothstep(.07,.42,contrast));
    } else {
      scene.r = texture(uScene, vUv + centered * ca).r;
      scene.b = texture(uScene, vUv - centered * ca).b;
    }

    vec3 bloom = texture(uBloom, vUv).rgb;
    vec3 col = scene + bloom * uBloomStrength;
    if(uTheme<.5){
      vec3 warm=mix(vec3(.28,.43,.52),vec3(.58,.40,.23),smoothstep(.0,.16,bloom.r-bloom.b));
      vec2 dx=vec2(5./float(textureSize(uBloom,0).x),0.);
      vec3 spill=texture(uBloom,vUv+dx).rgb+texture(uBloom,vUv-dx).rgb;
      spill+=.42*(texture(uBloom,vUv+dx*2.).rgb+texture(uBloom,vUv-dx*2.).rgb);
      col=scene + (bloom*warm + spill*vec3(.067,.085,.117))*(uBloomStrength/.43);
    }

    if (uTheme < 1.5) {
      col = aces(col * 1.08);
      if (uTheme > 0.5) {
        // Subtle authentic Matrix CRT phosphor scanline micro-texture
        float scan = 1.0 - 0.055 * (0.5 + 0.5 * sin(gl_FragCoord.y * 2.1 + uTime * 1.4));
        col *= scan;
      }
      float vig = 1.0 - r2 * 0.54;
      col *= clamp(vig, 0.58, 1.0);
    } else {
      col = clamp(col, 0.0, 1.0);
      float vig = 1.0 - r2 * 0.14;
      col *= clamp(vig, 0.86, 1.0);
    }
    float grain = (hash12(gl_FragCoord.xy + fract(uTime * 11.3)) - 0.5) * (uTheme > 1.5 ? 0.012 : 0.019);
    col = clamp(col + grain * (uTheme<.5 ? .42 : 1.), 0.0, 1.0);
    // Silky exposure cushion when switching between Dark (Holo/Matrix) and Pearl Light — prevents harsh blinding flash!
    vec3 midVeil = vec3(0.16, 0.21, 0.25);
    col = mix(midVeil, col, clamp(uExposure, 0.0, 1.0));
    fragColor = vec4(col, 1.0);
  }`;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`Shader compile error: ${err}`);
    }
    return sh;
  }

  function createProgram(gl, vs, fs) {
    const p = gl.createProgram();
    const s1 = compileShader(gl, gl.VERTEX_SHADER, vs);
    const s2 = compileShader(gl, gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, s1);
    gl.attachShader(p, s2);
    gl.linkProgram(p);
    gl.deleteShader(s1);
    gl.deleteShader(s2);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(p)}`);
    }
    const locs = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i);
      if (!info) continue;
      locs[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
    }
    return { p, u: locs };
  }

  function createFBO(gl, w, h, withDepth, useFloat) {
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, useFloat ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rbo = null;
    if (withDepth) {
      rbo = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rbo);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbo);
    }
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, rbo, w, h, ok };
  }

  function destroyFBO(gl, obj) {
    if (!obj) return;
    if (obj.fbo) gl.deleteFramebuffer(obj.fbo);
    if (obj.tex) gl.deleteTexture(obj.tex);
    if (obj.rbo) gl.deleteRenderbuffer(obj.rbo);
  }

  // ---- Build Suspended Floating Orbital Space Station + 8 Sculptural 3D Monoliths ----
  // Local-space refinements. All surfaces share the parent mesh, transform and GPU buffers.
  const between = (a, b, t) => a.map((x, k) => x + t * (b[k] - x));
  const unitVector = (p) => {
    const d = Math.hypot(...p);
    return p.map((x) => x / (d || 1));
  };
  function plane(points) {
    const [o, p, q] = points;
    const [a, b, c] = p.map((x, i) => x - o[i]),
      [d, e, f] = q.map((x, i) => x - o[i]);
    return unitVector([b * f - c * e, c * d - a * f, a * e - b * d]);
  }
  class Relief extends MeshBuilder {
    // Each step specifies the inset as a fraction, signed offset and shoulder material.
    recess(points, material, steps) {
      const n = plane(points);
      const centre = [0, 1, 2].map((i) => points.reduce((s, p) => s + p[i], 0) / points.length);
      let rim = points;
      for (const [amount, depth, finish] of steps) {
        const inner = points.map((p) => between(p, centre, amount).map((x, i) => x + n[i] * depth));
        for (let i = 0; i < rim.length; i++) {
          const k = (i + 1) % rim.length;
          super.addPolygon([rim[i], rim[k], inner[k], inner[i]], finish);
        }
        rim = inner;
      }
      super.addPolygon(rim, material);
    }
  }
  class Jewel extends Relief {
    addPolygon(p, mat) {
      if (mat === 1 && p.length === 3) {
        // Two lips, a dark seat, a polished sloping cut and the optical window.
        this.recess(p, 8, [
          [0.034, 0.004, 2],
          [0.054, 0.004, 9],
          [0.08, -0.006, 0],
          [0.108, -0.002, 2],
          [0.121, -0.002, 4],
          [0.146, -0.009, 0],
          [0.24, 0.009, 8]
        ]);
      } else if (mat === 3 && p.length === 4) {
        this.recess(p, 3, [
          [0.19, 0.002, 2],
          [0.28, 0.001, 0]
        ]);
      } else super.addPolygon(p, mat);
    }
  }
  class Inlaid extends Relief {
    addPolygon(p, mat) {
      const w = Math.hypot(...p[0].map((v, k) => p[1][k] - v));
      if (mat === 1 && w > 0.15) {
        this.recess(p, 11, [
          [0.045, 0.003, 2],
          [0.085, -0.008, 0],
          [0.11, -0.007, 4],
          [0.145, 0.002, 2]
        ]);
      } else if (mat === 5 && p.length === 3 && w > 0.3) {
        this.recess(p, 11, [
          [0.055, -0.008, 2],
          [0.104, -0.015, 0],
          [0.118, -0.014, 4],
          [0.18, -0.004, 2]
        ]);
      } else if (mat === 2 && p.length > 4) {
        this.recess(p, p.length === 6 ? 10 : 2, [
          [0.05, 0.004, 2],
          [0.08, 0.003, 0],
          [0.104, 0.003, 9]
        ]);
      } else if (p.length === 4 && (mat === 2 || mat === 5) && w > 0.04) {
        this.recess(p, mat, [
          [0.1, 0.003, 2],
          [0.16, 0.002, 0]
        ]);
      } else super.addPolygon(p, mat);
    }
  }
  class Honeycomb extends Relief {
    addPolygon(p, mat) {
      if (mat === 1 && p.length === 6)
        this.recess(p, 11, [
          [0.07, -0.008, 0],
          [0.12, -0.008, 2],
          [0.15, -0.007, 4],
          [0.22, -0.017, 0],
          [0.29, -0.009, 2]
        ]);
      else super.addPolygon(p, mat);
    }
  }
  class Rounded extends Relief {
    // Analytic normals prevent broad flat highlights. A smooth tube has no crease edges.
    addTorusRing(cx, cy, cz, R, r, segments, tube, tx, tz, mat) {
      const { sin, cos, PI } = Math;
      const count = Math.max(96, segments * 2),
        steps = mat === 4 ? 8 : 12;
      const rotate = ([x, y, z]) => {
        const h = y * cos(tx) - z * sin(tx);
        return [x * cos(tz) - h * sin(tz), x * sin(tz) + h * cos(tz), y * sin(tx) + z * cos(tx)];
      };
      const position = (p) => rotate(p).map((v, i) => v + [cx, cy, cz][i]);
      const point = (a, radius, h) => position([cos(a) * radius, h, sin(a) * radius]);
      const cell = (i, j) => {
        const a = (2 * PI * i) / count,
          b = (2 * PI * j) / steps;
        return [...point(a, R + r * cos(b), r * sin(b)), ...rotate([cos(a) * cos(b), sin(b), sin(a) * cos(b)]), mat];
      };
      const row = (i) => Array.from({ length: steps }, (_, j) => cell(i, j));
      let prev = row(0);
      for (let i = 1; i <= count; i++) {
        const next = row(i);
        for (let j = 0; j < steps; j++) {
          const k = (j + 1) % steps;
          this.verts.push(...prev[j], ...prev[k], ...next[k], ...prev[j], ...next[k], ...next[j]);
        }
        prev = next;
      }
      this.trim(point, R, r);
    }
    trim() {}
  }
  class Armillary extends Rounded {
    addOctahedron(...args) {
      this.beacon = true;
      super.addOctahedron(...args);
      this.beacon = false;
    }
    addPolygon(points, mat) {
      if (this.beacon)
        this.recess(points, 3, [
          [0.125, 0.002, 2],
          [0.23, 0.005, 9]
        ]);
      else if (points.length === 4 && (mat === 4 || mat === 5))
        this.recess(points, mat, [
          [0.105, 0.004, 2],
          [0.2, 0.004, 9],
          [0.51, 0.011, 2]
        ]);
      else super.addPolygon(points, mat);
    }
    trim(point, R, r) {
      // Twin machined lips and spaced index marks on the two broadest tracks.
      if (R < 1.0 || R > 1.5) return;
      const angle = (Math.PI * 2) / 144;
      const edgeStart = this.faces.length;
      for (let i = 0; i < 144; i++) {
        const a = angle * i,
          b = a + angle;
        const strip = (start, end, ri, ro, hi, ho, finish) =>
          this.addPolygon(
            [point(start, ri, hi), point(end, ri, hi), point(end, ro, ho), point(start, ro, ho)],
            finish
          );
        strip(a, b, R - r * 1.8, R, r * 0.38, r * 0.45, 9);
        strip(a, b, R - r * 1.96, R - r * 1.8, r * 0.24, r * 0.38, 2);
        strip(a, b, R - r * 1.96, R - r * 1.8, -r * 0.24, r * 0.24, 2);
        if (i % 2 === 0) {
          const long = i % 12 === 0;
          strip(
            a,
            a + (long ? 0.009 : 0.0045),
            R - r * (long ? 1.88 : 1.44),
            R - r * 0.74,
            r * 0.43,
            r * 0.56,
            long ? 4 : 2
          );
        }
      }
      // The metal lips and ticks catch light directly, without a wire overlay.
      this.faces.length = edgeStart;
    }
  }

  // Smooth only along the path. Never blend a bevel across different surfaces.
  function smoothBands(builder, id) {
    if (!['outreach', 'verification'].includes(id)) return builder;
    const v = builder.verts,
      groups = new Map();
    for (let i = 0; i < v.length; i += 7) {
      const key = [v[i], v[i + 1], v[i + 2]].map((x) => Math.round(x * 1e5)).join('/') + '/' + v[i + 6];
      const items = groups.get(key) || [];
      const group = items.find((g) => g.axis.every((x, k) => Math.abs(x - v[i + 3 + k]) < 0.3));
      if (group) {
        group.offsets.push(i + 3);
        for (let k = 0; k < 3; k++) group.sum[k] += v[i + 3 + k];
      } else items.push({ axis: v.slice(i + 3, i + 6), sum: v.slice(i + 3, i + 6), offsets: [i + 3] });
      groups.set(key, items);
    }
    for (const items of groups.values())
      for (const { sum, offsets } of items) {
        const n = unitVector(sum);
        for (const j of offsets) for (let k = 0; k < 3; k++) v[j + k] = n[k];
      }
    return builder;
  }

  function buildWorldGeometries(gl) {
    const g = {};

    // SUSPENDED FLOATING ORBITAL STATION HULL (y = 0.0, floating 1.35m ABOVE the abyss floor!)
    const campus = new Rounded();
    // 2 Main Sovereign Floating Wing Decks + 2 Compact Cantilevered South-Ring Embedded Branch Pods!
    campus.addChamferedTerrace(-5.65, -0.50, 2.02, 3.78, 0.42, 0.0, 0.11, 0, 0.44);
    campus.addChamferedTerrace( 5.65, -0.50, 2.02, 3.78, 0.42, 0.0, 0.11, 0, 0.44);
    campus.addChamferedTerrace(-4.25,  5.20, 1.50, 0.96, 0.32, 0.0, 0.10, 0, 0.30);
    campus.addChamferedTerrace( 4.25,  5.20, 1.50, 0.96, 0.32, 0.0, 0.10, 0, 0.30);
    // Angled radial structural gusset struts physically bolting both independent branch pods directly into the outer titanium orbital ring!
    const angRev = Math.atan2(4.85, -4.25);
    const angStu = Math.atan2(4.85,  4.25);
    campus.addBox(-5.24, 0.02, 6.33, 2.10, 0.08, 0.36, 2, angRev);
    campus.addBox( 5.24, 0.02, 6.33, 2.10, 0.08, 0.36, 2, angStu);

    // Suspended Central Verification Octagonal Deck + Deep Tapered Reactor Keel Underneath!
    campus.addPrism(0, 0.0, -0.45, 1.82, 1.66, 0.16, 8, 0, Math.PI / 8);
    campus.addPrism(0, 0.16, -0.45, 1.50, 1.44, 0.10, 8, 2, Math.PI / 8);
    campus.addPrism(0, -0.68, -0.45, 0.48, 1.62, 0.68, 8, 0, Math.PI / 8); // heavy floating underside hull keel!
    campus.addPrism(0, -0.82, -0.45, 0.24, 0.46, 0.14, 8, 3, Math.PI / 8); // glowing underside gravity-core ring!

    // Twin Extruded Structural Bridge Spans joining Wings <-> Central Verification Core
    campus.addBox(-2.58, 0.14, -0.45, 2.25, 0.08, 0.72, 0);
    campus.addBox( 2.58, 0.14, -0.45, 2.25, 0.08, 0.72, 0);
    campus.addBox(-2.58, 0.21, -0.82, 2.25, 0.04, 0.05, 2);
    campus.addBox(-2.58, 0.21, -0.08, 2.25, 0.04, 0.05, 2);
    campus.addBox( 2.58, 0.21, -0.82, 2.25, 0.04, 0.05, 2);
    campus.addBox( 2.58, 0.21, -0.08, 2.25, 0.04, 0.05, 2);

    // Sleek Brushed-Titanium Outer Orbital Station Structural Ring (unites all decks as one floating Space Station!)
    campus.addTorusRing(0, -0.04, 0.35, 8.95, 0.055, 64, 6, 0, 0, 2);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      campus.addBox(Math.cos(a) * 8.95, -0.04, 0.35 + Math.sin(a) * 8.95, 0.26, 0.14, 0.26, 2, -a);
    }
    // Recessed docking lights, radial ribs and under-deck service ring.
    campus.addTorusRing(0, -.28, .35, 8.84, .036, 112, 5, 0, 0, 4);
    for (let i = 0; i < 120; ++i) {
      const a = i * Math.PI / 60;
      const x = Math.cos(a), z = Math.sin(a);
      const major = i % 5 === 0;
      campus.addBox(x*8.94, .032, .35+z*8.94, major ? .43 : .14, .035, major ? .085 : .04, major ? 3 : 4, a);
      if (major) campus.addBox(x*8.91, -.15, .35+z*8.91, .25, .32, .135, 2, a);
    }
    for (const side of [-1, 1]) {
      for (let j = 0; j < 16; ++j) {
        const z = j*.41 - 3.55;
        campus.addBox(side*7.55, .03, z, .25, .27, .30, 2);
        campus.addBox(side*7.56, .18, z, .12, .04, .21, j%4 ? 4 : 3);
      }
      if (typeof StationCurves === 'undefined') continue;
      for (const lane of [-1, 1]) {
        const curve = new StationCurves.CatmullRomCurve3(
          [[1.4,.37,.55],[2.0,.68,.95],[3.3,.58,1.05],[4.1,.26,1.23],[5.2,.21,1.6]]
            .map(([x,y,z]) => new StationCurves.Vector3(side*x,y,lane*z-.45)));
        const points = curve.getSpacedPoints(28);
        const frames = curve.computeFrenetFrames(28, false);
        let last;
        points.forEach((p, i) => {
          const ring = Array.from({length: 6}, (_,j) => {
            const a = j*Math.PI/3;
            return p.clone().addScaledVector(frames.normals[i], .043*Math.cos(a))
              .addScaledVector(frames.binormals[i], .043*Math.sin(a)).toArray();
          });
          if (last) ring.forEach((v,j) => {
            const k = (j+1)%6;
            campus.addPolygon([last[j], last[k], ring[k], v], i%7 === 0 ? 2 : 7);
          });
          last = ring;
        });
      }
    }
    g.campus = campus.build(gl, 20);
    const dial = new Rounded();
    dial.addTorusRing(0, 0, 0, 1, .022, 64, 5, 0, 0, 2);
    for (let k=0; k<48; ++k) {
      const a = k*Math.PI/24;
      const major = k%6 === 0;
      dial.addBox(Math.cos(a), .018, Math.sin(a), major ? .18 : .062, .032, major ? .05 : .026, major ? 3 : 4, a);
    }
    g.dial = dial.build(gl, 24);
    const scan = new Rounded();
    scan.addTorusRing(0, 0, 0, 1, .018, 64, 4, 0, 0, 4);
    g.scan = scan.build(gl, 25);

    // BRANCH A (02 独立评审 · 红队审计支路): Independent inner violet sliding busbar (z = 3.08, x = -5.40..+3.60)
    // Physically isolated from Studio's feeder at x = +4.25 (zero crossing!)
    const revRail = new MeshBuilder();
    revRail.addBox(-0.90, 0.07, 3.08, 9.0, 0.045, 0.12, 2);
    revRail.addBox(-0.90, 0.11, 3.08, 8.8, 0.024, 0.042, 3);
    revRail.addBox(-4.25, 0.06, 3.66, 0.24, 0.05, 1.24, 0);
    revRail.addBox(-4.25, 0.10, 3.66, 0.045, 0.022, 1.18, 3);
    revRail.addBox(-5.45, 0.11, 3.08, 0.18, 0.14, 0.24, 2);
    revRail.addBox( 3.65, 0.11, 3.08, 0.18, 0.14, 0.24, 2);
    g.revRail = revRail.build(gl, 20);

    // BRANCH B (06 工具与表达 · 工具基建支路): Independent outer ice-cyan sliding busbar (z = 3.88, x = -3.60..+5.40)
    // Physically isolated from Review's feeder at x = -4.25 (zero crossing!)
    const stuRail = new MeshBuilder();
    stuRail.addBox( 0.90, 0.07, 3.88, 9.0, 0.045, 0.12, 2);
    stuRail.addBox( 0.90, 0.11, 3.88, 8.8, 0.024, 0.042, 3);
    stuRail.addBox( 4.25, 0.06, 4.08, 0.24, 0.05, 0.44, 0);
    stuRail.addBox( 4.25, 0.10, 4.08, 0.045, 0.022, 0.40, 3);
    stuRail.addBox(-3.65, 0.11, 3.88, 0.18, 0.14, 0.24, 2);
    stuRail.addBox( 5.45, 0.11, 3.88, 0.18, 0.14, 0.24, 2);
    g.stuRail = stuRail.build(gl, 20);

    // Dynamic 3D Sliding Rheostat Wiper Contact (instanced independently on Branch A & Branch B rails!)
    const wiper = new MeshBuilder();
    wiper.addBox(0, 0.14, 0, 0.50, 0.11, 0.30, 2);
    wiper.addOctahedron(0, 0.27, 0, 0.15, 0.17, 0.15, 3);
    g.wiper = wiper.build(gl, 18);

    // 3D Crystalline Bridge Payload Shuttle (glides along wings <-> Lean Core <-> Mathesis!)
    const shuttle = new MeshBuilder();
    shuttle.addOctahedron(0, 0, 0, 0.16, 0.055, 0.07, 3, 0);
    shuttle.addBox(0, 0, 0, 0.14, 0.025, 0.14, 2, 0);
    g.shuttle = shuttle.build(gl, 16);

    // Lean4Human launch tower and discoverer craft. The mothership is built by setVesselCrew.
    if (typeof Lean4HumanFrontier !== 'undefined') {
      const solid = (faces, crease = 20) => {
        const mesh = new Honeycomb();
        for (const [points, material] of faces) mesh.addPolygon(points, material);
        return mesh.build(gl, crease);
      };
      // A honeycomb is drawn like the station's sculptures: one mesh for each tint, creased at 48 degrees.
      const hullMeshes = model => ({
        parts: Object.entries(model.parts).map(([tint, faces]) => ({ mesh: solid(faces, 48), tint })),
        light: solid(model.light, 48),
        berths: model.berths.length ? solid(model.berths, 48) : null
      });
      g.tower = hullMeshes(Lean4HumanFrontier.tower());
      const cell=Lean4HumanFrontier.craft();
      g.craft = hullMeshes(cell);
      g.cellRadius=cell.stern;
      g.hullMeshes = hullMeshes;
    }

    // Pedestal Hex Plinth
    const plinth = new Inlaid();
    plinth.addPrism(0, 0.0, 0, 0.92, 0.80, 0.10, 6, 0, Math.PI / 6);
    plinth.addPrism(0, 0.10, 0, 0.70, 0.66, 0.06, 6, 2, Math.PI / 6);
    g.plinth = plinth.build(gl, 20);

    // 00 // VERIFICATION — Stepped Crystalline Octagonal Spire + Inner Core + Hopf Bands
    const verBase = new Inlaid();
    verBase.addPrism(0, 0.0, 0, 0.76, 0.62, 0.46, 8, 1, Math.PI / 8);
    verBase.addPrism(0, 0.50, 0, 0.58, 0.44, 0.52, 8, 1, Math.PI / 8);
    verBase.addPrism(0, 1.06, 0, 0.40, 0.02, 0.64, 8, 1, Math.PI / 8);
    verBase.addPrism(0, 0.12, 0, 0.24, 0.18, 1.20, 6, 3, 0);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      verBase.addBox(Math.cos(a) * 0.72, 0.56, Math.sin(a) * 0.72, 0.07, 1.08, 0.22, 2, -a);
    }
    g.verification = verBase.build(gl, 18);

    // 01 // RESEARCH — Igloo Fractured Floating Crystal Icosahedron Monolith
    const resCore = new MeshBuilder();
    resCore.addOctahedron(0, 0, 0, 0.28, 0.36, 0.28, 3);
    g.resCore = resCore.build(gl, 15);
    const resShell = new Inlaid();
    const resCrown = new Inlaid();
    g.tints = Object.fromEntries(Object.entries(StationModels.colors).map(([name, rgb]) =>
      [name, rgb.map(channel => channel / 255)]));
    // The five plates incident on vertex 0 form one orbit of a 72° rotation.
    const { vertices, faces } = StationModels.icosahedron;
    for (const indices of faces) {
      const corners = indices.map(i => vertices[i].map(v => v * 0.68));
      const center = [0, 1, 2].map(axis => (corners[0][axis] + corners[1][axis] + corners[2][axis]) / 3);
      const normal = center.map(v => v / Math.hypot(...center));
      const rim = corners.map(p => p.map((v, axis) => v + 0.09 * normal[axis]));
      if (!indices.includes(0)) {
        resShell.addPolygon(rim, 5);
        continue;
      }
      const inset = corners.map(p => p.map((v, axis) =>
        0.80 * v + 0.20 * center[axis] + 0.104 * normal[axis]));
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        resShell.addPolygon([rim[i], rim[j], inset[j], inset[i]], 2);
      }
      resCrown.addPolygon(inset, 1);
    }
    g.resShell = resShell.build(gl, 18);
    g.resCrown = resCrown.build(gl, 18);

    // Each tint shares a draw call across its crystal, titanium and emissive panels.
    g.stationModels = {};
    for (const id of StationModels.ids) {
      const { vertices, faces, lift, speed } = StationModels.get(id);
      const builders = new Map();
      for (const { indices, finish } of faces) {
        const tint = id === 'review' ? 'cyan' : finish.tint;
        if (!builders.has(tint)) builders.set(tint, new MeshBuilder());
        builders.get(tint).addPolygon(indices.map(i => vertices[i]), id === 'review' ? 6 : finish.material);
      }
      const parts = Array.from(builders, ([tint, builder]) => ({
        mesh: smoothBands(builder, id).build(gl, 48),
        color: g.tints[tint]
      }));
      g.stationModels[id] = { parts, lift, speed };
    }

    // 03 // BOOKS — Stratified Floating Glass Archive Monolith
    g.bookPages = StationModels.jetPages.map(({ order, trace }) => {
      const slab = new Inlaid();
      slab.addChamferedTerrace(0, 0, 0.66, 0.46, 0.14, -0.04, 0.04, 2);
      // A recessed-colour inset makes the trace legible on the polished glass leaf.
      const inset = [[-.48,-.385],[-.57,-.29],[-.57,.29],[-.48,.385],
        [.48,.385],[.57,.29],[.57,-.29],[.48,-.385]];
      slab.addPolygon(inset.map(([x, z]) => [x, 0.042, z]), 5);
      // Inlay the partial sum into the upper surface and index its coefficients on the fore-edge.
      const ribbon = trace.map(([x, sum]) => {
        const z = 0.30 - sum * 0.20;
        return [[x * 0.53, 0.048, z - 0.016], [x * 0.53, 0.048, z + 0.016]];
      });
      for (let i = 1; i < ribbon.length; i++) {
        slab.addPolygon([ribbon[i - 1][0], ribbon[i - 1][1], ribbon[i][1], ribbon[i][0]], 4);
      }
      for (let k = 0; k <= order; k++) {
        slab.addBox(-0.40 + k * 0.14, 0, 0.465, 0.076, 0.047, 0.016, k === order ? 4 : 2);
      }
      return slab.build(gl, 20);
    });
    const bookCore = new MeshBuilder();
    bookCore.addBox(0, 0.60, 0, 0.14, 0.96, 0.14, 4, Math.PI / 4);
    g.bookCore = bookCore.build(gl, 18);

    // 06 // STUDIO — Nested Brutalist Precision Foundry Cube Monolith
    const stuOuter = new Inlaid();
    const stuTrace = new MeshBuilder();
    const half = 0.44, rail = 0.065;
    for (const { from, to, axis, lit } of StationModels.bladeEdges) {
      const center = from.map((v, i) => half * (v + to[i]) / 2);
      const size = [rail, rail, rail];
      size[axis] = 2 * half + rail;
      stuOuter.addBox(...center, ...size, lit ? 5 : 2);
      if (lit) {
        // A narrow conductor follows the exposed corner of each selected rail.
        const contact = center.map((v, i) => i === axis ? 0 : v + from[i] * rail * 0.46);
        const width = [0.032, 0.032, 0.032];
        width[axis] = 2 * half - 0.075;
        stuTrace.addBox(...contact, ...width, 4);
      }
    }
    for (const corner of StationModels.bladeCorners) {
      stuOuter.addOctahedron(...corner.map(v => v * half), 0.078, 0.078, 0.078, 5);
    }
    g.stuOuter = stuOuter.build(gl, 20);
    g.stuTrace = stuTrace.build(gl, 20);
    const stuInner = new Inlaid();
    stuInner.addBox(0, 0, 0, 0.48, 0.48, 0.48, 1);
    stuInner.addOctahedron(0, 0, 0, 0.24, 0.24, 0.24, 3);
    g.stuInner = stuInner.build(gl, 18);

    // A0 // DIRECTION (AKASHA EYE / 阿卡西之眼) — Sovereign Levitating Diamond Eye Core + Quad Celestial Astrolabe Rings
    const dirCore = new Jewel();
    // A narrow stepped girdle catches light between the two original diamond tips.
    const girdle = [[.062, .536], [.028, .569], [0, .586], [-.028, .569], [-.062, .536]].map(([y, r]) =>
      Array.from({ length: 4 }, (_, i) => {
        const a = Math.PI / 4 + i * Math.PI / 2;
        return [r * Math.cos(a), y, r * Math.sin(a)];
      }));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      dirCore.addPolygon([girdle[0][j], girdle[0][i], [0, .82, 0]], 1);
      for (let k = 1; k < girdle.length; k++) {
        const upper = girdle[k - 1], lower = girdle[k];
        dirCore.addPolygon([upper[i], upper[j], lower[j], lower[i]], k === 2 ? 4 : 2);
      }
      dirCore.addPolygon([girdle[4][i], girdle[4][j], [0, -.82, 0]], 1);
    }
    dirCore.addOctahedron(0, 0, 0, 0.30, 0.32, 0.30, 3, 0);
    // Zenith & nadir sacred golden axis needles crowning the Eye of Akasha
    dirCore.addPrism(0,  0.80, 0, 0.10, 0.008, 0.36, 4, 3, Math.PI / 4);
    dirCore.addPrism(0, -1.16, 0, 0.008, 0.10, 0.36, 4, 3, Math.PI / 4);
    g.dirCore = dirCore.build(gl, 16);
    const dirRing = new Armillary();
    dirRing.addTorusRing(0, 0, 0, 1.32, 0.022, 48, 6, 0.14, -0.10, 2);
    dirRing.addTorusRing(0, 0, 0, 1.06, 0.036, 36, 6, 0.36, 0.20, 2);
    dirRing.addTorusRing(0, 0, 0, 0.80, 0.024, 32, 6, -0.58, -0.35, 2);
    dirRing.addTorusRing(0, 0, 0, 1.62, 0.022, 56, 6, -0.08, 0.14, 2);
    // 4 luminous cardinal diamond beacons mounted on the grand outer celestial ring
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      dirRing.addOctahedron(Math.cos(a) * 1.62, Math.sin(a) * 0.14, Math.sin(a) * 1.62, 0.085, 0.11, 0.085, 3, 0);
    }
    // Two compact sight mounts sit at opposite ends of one diameter of the outer ring.
    const dialPoint = (angle, radius, height) => {
      const x = radius * Math.cos(angle), z = radius * Math.sin(angle);
      const y = height * Math.cos(0.14) - z * Math.sin(0.14);
      return [x * Math.cos(-0.10) - y * Math.sin(-0.10), x * Math.sin(-0.10) + y * Math.cos(-0.10),
        height * Math.sin(0.14) + z * Math.cos(0.14)];
    };
    // Ten engraved graduations complete the twelve positions with the two sights.
    for (let i = 1; i < 12; i++) {
      if (i === 6) continue;
      const angle = StationModels.dialPoles[0] + i * Math.PI / 6;
      const inner = i % 3 === 0 ? 1.21 : 1.255;
      dirRing.addPolygon([dialPoint(angle - .014, inner, .008), dialPoint(angle + .014, inner, .008),
        dialPoint(angle + .014, 1.329, .008), dialPoint(angle - .014, 1.329, .008)], 2);
    }
    for (const [i, angle] of StationModels.dialPoles.entries()) {
      const outline = [[angle - 0.105, 1.32], [angle, 1.405], [angle + 0.105, 1.32], [angle, 1.235]];
      const plate = outline.map(([azimuth, radius]) => dialPoint(azimuth, radius, 0.026));
      const lower = outline.map(([azimuth, radius]) => dialPoint(azimuth, radius, -0.026));
      dirRing.addPolygon(lower, 2);
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        dirRing.addPolygon([plate[j], plate[k], lower[k], lower[j]], 2);
      }
      dirRing.addPolygon(plate.slice().reverse(), i === 0 ? 4 : 5);
    }
    g.dirRing = dirRing.build(gl, 28);

    // Volumetric Light Cylinder (open cylinder height 0..1, radius 1)
    const volVerts = [];
    const segs = 24;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      volVerts.push(
        c0, 0, s0, c0, 0, s0,  c1, 0, s1, c1, 0, s1,  c1, 1, s1, c1, 0, s1,
        c0, 0, s0, c0, 0, s0,  c1, 1, s1, c1, 0, s1,  c0, 1, s0, c0, 0, s0
      );
    }
    const volVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, volVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(volVerts), gl.STATIC_DRAW);
    g.vol = { vbo: volVbo, count: volVerts.length / 6 };

    // Volumetric Global Surveillance Cone (radiates DOWNWARD from Supreme Akasha Eye over all galaxies & station!)
    const coneVerts = [];
    const cSegs = 32;
    const topR = 0.16, botR = 1.0;
    for (let i = 0; i < cSegs; i++) {
      const a0 = (i / cSegs) * Math.PI * 2;
      const a1 = ((i + 1) / cSegs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      coneVerts.push(
        c0 * botR, 0, s0 * botR, c0, 0.25, s0,  c1 * botR, 0, s1 * botR, c1, 0.25, s1,  c1 * topR, 1, s1 * topR, c1, 0.25, s1,
        c0 * botR, 0, s0 * botR, c0, 0.25, s0,  c1 * topR, 1, s1 * topR, c1, 0.25, s1,  c0 * topR, 1, s0 * topR, c0, 0.25, s0
      );
    }
    const coneVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, coneVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(coneVerts), gl.STATIC_DRAW);
    g.cone = { vbo: coneVbo, count: coneVerts.length / 6 };

    // Lowered Infinite Reflective Abyss Floor Quad (STRATUM 1: y = -1.35!)
    const fl = 48;
    const fy = -1.35;
    const floorVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, floorVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -fl, fy, -fl,  fl, fy, -fl,  fl, fy,  fl,
      -fl, fy, -fl,  fl, fy,  fl, -fl, fy,  fl
    ]), gl.STATIC_DRAW);
    g.floor = { vbo: floorVbo, count: 6 };

    // 3D Cylindrical Matrix Code-Rain Curtain Geometry (radius = 38m, y = -8..28m, wraps 360° around observatory!)
    const rainVerts = [];
    const rSegs = 72, rRad = 38.0, yBot = -8.0, yTop = 28.0;
    for (let i = 0; i < rSegs; i++) {
      const u0 = i / rSegs, u1 = (i + 1) / rSegs;
      const a0 = u0 * Math.PI * 2, a1 = u1 * Math.PI * 2;
      const x0 = Math.sin(a0) * rRad, z0 = -Math.cos(a0) * rRad - 0.55;
      const x1 = Math.sin(a1) * rRad, z1 = -Math.cos(a1) * rRad - 0.55;
      rainVerts.push(
        x0, yBot, z0, u0, 0,  x1, yBot, z1, u1, 0,  x1, yTop, z1, u1, 1,
        x0, yBot, z0, u0, 0,  x1, yTop, z1, u1, 1,  x0, yTop, z0, u0, 1
      );
    }
    const rainVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, rainVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rainVerts), gl.STATIC_DRAW);
    g.rainWall = { vbo: rainVbo, count: rainVerts.length / 5 };

    // 3D Sacred Celestial Meridian Rings & Ascending Double-Helix Qi Ribbons (周天星轨阵环 — between Ground & Akasha Eye!)
    const ringVerts = [];
    const addCelestialCircle = (yCenter, rad, tiltX, tiltZ, segs, col, alpha, ticks = 24) => {
      const cx = Math.cos(tiltX), sx = Math.sin(tiltX);
      const cz = Math.cos(tiltZ), sz = Math.sin(tiltZ);
      const pt = (a, r) => {
        let x = Math.sin(a) * r, y = 0, z = -Math.cos(a) * r;
        const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
        const x2 = x * cz - y1 * sz, y2 = x * sz + y1 * cz;
        return [x2, y2 + yCenter, z1 - 0.55];
      };
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        // Gently soften the immediate front camera window so the foreground Space Station stays crystal-clear
        const frontFade = 0.28 + 0.72 * (1.0 - Math.max(0, Math.cos(a0 - Math.PI)) * 0.75);
        const p0 = pt(a0, rad), p1 = pt(a1, rad);
        ringVerts.push(
          p0[0], p0[1], p0[2], col[0], col[1], col[2], alpha * frontFade,
          p1[0], p1[1], p1[2], col[0], col[1], col[2], alpha * frontFade
        );
      }
      for (let k = 0; k < ticks; k++) {
        const a = (k / ticks) * Math.PI * 2;
        const frontFade = 0.25 + 0.75 * (1.0 - Math.max(0, Math.cos(a - Math.PI)) * 0.75);
        const pIn = pt(a, rad - (k % 3 === 0 ? 0.34 : 0.16));
        const pOut = pt(a, rad + (k % 3 === 0 ? 0.26 : 0.12));
        ringVerts.push(
          pIn[0], pIn[1], pIn[2], col[0], col[1], col[2], alpha * 1.45 * frontFade,
          pOut[0], pOut[1], pOut[2], col[0], col[1], col[2], alpha * 1.45 * frontFade
        );
      }
    };
    addCelestialCircle(1.25, 10.35,  0.04,  0.02, 128, [0.56, 0.86, 0.90], 0.14, 24);
    addCelestialCircle(2.50, 10.95, -0.05, -0.03, 128, [0.68, 0.86, 0.96], 0.13, 24);
    addCelestialCircle(3.75, 10.55,  0.03, -0.02, 128, [0.92, 0.84, 0.66], 0.16, 18);
    // Twin ultra-gentle ascending 3D helical silk ribbons sweeping from Ground -> Celestial Orbit below Akasha Eye
    for (let strand = 0; strand < 2; strand++) {
      const hSegs = 80;
      const offset = strand * Math.PI;
      const hCol = strand === 0 ? [0.56, 0.88, 0.90] : [0.92, 0.83, 0.64];
      for (let i = 0; i < hSegs; i++) {
        const u0 = i / hSegs, u1 = (i + 1) / hSegs;
        const a0 = -2.25 + u0 * 4.5 + offset * 0.18;
        const a1 = -2.25 + u1 * 4.5 + offset * 0.18;
        const r0 = 10.9 - u0 * 0.50 + Math.sin(u0 * Math.PI * 2) * 0.30;
        const r1 = 10.9 - u1 * 0.50 + Math.sin(u1 * Math.PI * 2) * 0.30;
        const y0 = 0.40 + u0 * 3.65;
        const y1 = 0.40 + u1 * 3.65;
        const env = Math.sin(u0 * Math.PI) * 0.14;
        ringVerts.push(
          Math.sin(a0) * r0, y0, -Math.cos(a0) * r0 - 0.55, hCol[0], hCol[1], hCol[2], env,
          Math.sin(a1) * r1, y1, -Math.cos(a1) * r1 - 0.55, hCol[0], hCol[1], hCol[2], env
        );
      }
    }
    const celestialRingVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, celestialRingVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ringVerts), gl.STATIC_DRAW);
    g.celestialRings = { vbo: celestialRingVbo, count: ringVerts.length / 7 };

    // Survey meridian in unit coordinates, scaled to the live field at draw time.
    const dialVertices=[];
    const ice=[.47,.84,1],brass=[1,.79,.46];
    const mark=(a,r,y,rgb,alpha)=>dialVertices.push(Math.sin(a)*r,y,-Math.cos(a)*r,...rgb,alpha);
    for(let i=0;i<480;i++) {
      const step=Math.PI/240,a=i*step;
      const light=.64-.24*Math.cos(a);
      const segment=(r,y,opacity,color=ice)=>{
        mark(a,r,y,color,opacity*light);
        mark(a+step,r,y,color,opacity*light);
      };
      segment(1,0,.6);
      segment(1,-.11,.24);
      if(i%40<27)segment(.977,0,.31);
      if(i%40<6)segment(1.007,0,.9,i%80<6?brass:ice);
      if(i%2===0) {
        const major=i%20===0, color=major?brass:ice;
        mark(a,1.013,0,color,major?.92:.39);
        mark(a,major?1.05:i%10===0?1.035:1.024,0,color,major?.92:.39);
      }
    }
    const dialVbo=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,dialVbo);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(dialVertices),gl.STATIC_DRAW);
    g.surveyDial={vbo:dialVbo,count:dialVertices.length/7};

    // Full-screen Post Quad
    const quadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    g.quad = { vbo: quadVbo, count: 6 };

    // Shared Truth DAG and full atlas GPU buffers.
    g.starVbo = gl.createBuffer();
    g.starCount = 0;
    g.nebulaVbo = gl.createBuffer();
    g.nebulaCount = 0;
    g.dagEdgeVbo = gl.createBuffer();
    g.dagEdgeCount = 0;
    g.atlasNodeVbo = gl.createBuffer();
    g.atlasNodeCount = 0;
    g.atlasEdgeVbo = gl.createBuffer();
    g.atlasEdgeCount = 0;

    return g;
  }

  function createMatrixGlyphAtlas(gl) {
    // Pure crisp Binary 0 / 1 glyph atlas (multiple subtle weights & framed digital variants, ZERO katakana!)
    const N = 16, cell = 32;
    const count = 16;
    const c = document.createElement('canvas');
    c.width = c.height = N * cell;
    const g = c.getContext('2d');
    if (g) {
      g.clearRect(0, 0, c.width, c.height);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let i = 0; i < count; i++) {
        const ch = (i % 2 === 0) ? '0' : '1';
        const x = (i % N) * cell + cell * 0.5;
        const y = Math.floor(i / N) * cell + cell * 0.53;
        const variant = Math.floor(i / 2);
        const weight = variant % 3 === 0 ? 700 : (variant % 3 === 1 ? 500 : 400);
        const px = variant >= 6 ? Math.round(cell * 0.62) : Math.round(cell * 0.74);
        g.font = `${weight} ${px}px "Geist Mono", ui-monospace, monospace`;
        g.fillStyle = '#ffffff';
        g.fillText(ch, x, y);
        // Subtle crisp corner frame on 2 of the 16 variants for authentic digital bit-cell readout feel
        if (variant === 7) {
          g.strokeStyle = 'rgba(255, 255, 255, 0.42)';
          g.lineWidth = 1.2;
          g.strokeRect((i % N) * cell + 4.5, Math.floor(i / N) * cell + 4.5, cell - 9, cell - 9);
        }
      }
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { tex, count };
  }

  class TrureGL {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: true,
        depth: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false
      });
      if (!gl) throw new Error('WebGL2 unavailable');
      this.gl = gl;
      this.contextLost = false;
      canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.contextLost = true; }, false);
      canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; }, false);
      this.hasFloat = Boolean(gl.getExtension('EXT_color_buffer_float'));

      this.skyProg = createProgram(gl, SKY_VS, SKY_FS);
      this.floorProg = createProgram(gl, FLOOR_VS, FLOOR_FS);
      this.pbrProg = createProgram(gl, PBR_VS, PBR_FS);
      this.edgeProg = createProgram(gl, EDGE_VS, EDGE_FS);
      this.volProg = createProgram(gl, VOL_VS, VOL_FS);
      this.starProg = createProgram(gl, STAR_VS, STAR_FS);
      this.dagLineProg = createProgram(gl, DAG_LINE_VS, DAG_LINE_FS);
      this.rainProg = createProgram(gl, RAIN_VS, RAIN_FS);
      this.brightProg = createProgram(gl, QUAD_VS, BRIGHT_FS);
      this.blurProg = createProgram(gl, QUAD_VS, BLUR_FS);
      this.compProg = createProgram(gl, QUAD_VS, COMPOSITE_FS);

      this.geo = buildWorldGeometries(gl);
      this.matrixAtlas = createMatrixGlyphAtlas(gl);
      this.projMat = M4.create();
      this.viewMat = M4.create();
      this.viewProj = M4.create();
      this.modelMat = M4.create();
      this.identityMat = M4.identity(M4.create());
      this.camPos = [0, 10, 22];
      this.fovY = (37 * Math.PI) / 180;
      this.cssW = 1280;
      this.cssH = 720;
      this.dpr = 1;
      this.yaw = 0;
      this.pitch = 0.4;

      this.sceneFBO = null;
      this.bloomA = null;
      this.bloomB = null;
      this.fboW = 0;
      this.fboH = 0;
      this.starHash = '';
      this.atlasHash = '';
      this.clusterCenters = new Map();
      this.skyClusters = []; // cached 3D celestial ring positions of Truth DAG clusters
      this.lanternStars = []; // cached 3D world positions + records of Conjecture Lantern Stars for interactive hover/click!
      this.gatherVec = new Float32Array(36);
      this.gatherPivot = new Float32Array(27);
      this.gatherBasis = new Float32Array(81);
      this.gatherAlpha = new Float32Array(9);
      this.surveyLens = new Float32Array(36);
      this.growthDetail = new Float32Array(9);
      this.setGather([]);
    }

    // Per-galaxy gather transforms: [{ cid, pivot, offset, scale, stretch, alpha }]; unlisted galaxies stay put.
    setGather(entries) {
      this.gatherVec.fill(0);
      this.gatherPivot.fill(0);
      this.gatherBasis.fill(0);
      this.gatherAlpha.fill(1);
      this.surveyLens.fill(0);
      for (let i = 0; i < 9; i++) {
        this.gatherVec[i * 4 + 3] = 1;
        for (let j=0;j<3;j++) this.gatherBasis[i*9+j*4] = 1;
      }
      for (const e of entries || []) {
        const slot = Number(e.cid) + 1;
        if (!(slot >= 1 && slot <= 8)) continue;
        this.gatherVec.set([e.offset[0], e.offset[1], e.offset[2], e.scale], slot * 4);
        this.gatherPivot.set(e.pivot, slot * 3);
        if (e.basis) this.gatherBasis.set(e.basis,slot*9);
        else if (e.stretch) for (let j=0;j<3;j++) this.gatherBasis[slot*9+j*4] = e.stretch[j];
        this.gatherAlpha[slot] = e.alpha;
        if(e.lens) {
          this.surveyLens.set(e.lens,slot*4);
          this.surveyLens[3]=1;
        }
      }
    }

    applyGather(p, cid) {
      const slot = cid == null ? 0 : Number(cid) + 1;
      if (!(slot >= 1 && slot <= 8)) return p;
      const g = this.gatherVec, q = this.gatherPivot, m = this.gatherBasis, o = slot * 4, b = slot * 3, k = slot * 9;
      const x=p[0]-q[b], y=p[1]-q[b+1], z=p[2]-q[b+2];
      const point=[0,1,2].map(i=>q[b+i]+(m[k+i]*x+m[k+3+i]*y+m[k+6+i]*z)*g[o+3]+g[o+i]);
      const lens=this.surveyLens;
      if(!lens[o+3])return point;
      const d=Math.hypot(point[0]-lens[o],point[1]-lens[o+1],point[2]-lens[o+2]);
      return point.map((v,i)=>v+(v-lens[o+i])*4/(1+d/lens[o+3]));
    }

    bindGather(prog) {
      const gl = this.gl;
      gl.uniform4fv(prog.u.uGather, this.gatherVec);
      gl.uniform3fv(prog.u.uGatherPivot, this.gatherPivot);
      gl.uniformMatrix3fv(prog.u.uGatherBasis, false, this.gatherBasis);
      gl.uniform1fv(prog.u.uGatherAlpha, this.gatherAlpha);
      gl.uniform4fv(prog.u.uLens, this.surveyLens);
      if (prog === this.starProg) gl.uniform1fv(prog.u.uGrowthDetail, this.growthDetail);
    }

    ensureSize(cssW, cssH, dpr) {
      this.cssW = Math.max(1, cssW);
      this.cssH = Math.max(1, cssH);
      this.dpr = Math.min(2, dpr || 1);
      const pw = Math.round(this.cssW * this.dpr);
      const ph = Math.round(this.cssH * this.dpr);
      if (this.canvas.width !== pw || this.canvas.height !== ph) {
        this.canvas.width = pw;
        this.canvas.height = ph;
      }
      if (this.fboW !== pw || this.fboH !== ph) {
        const gl = this.gl;
        destroyFBO(gl, this.sceneFBO);
        destroyFBO(gl, this.bloomA);
        destroyFBO(gl, this.bloomB);
        const bw = Math.max(2, Math.floor(pw * 0.75));
        const bh = Math.max(2, Math.floor(ph * 0.75));
        this.sceneFBO = createFBO(gl, pw, ph, true, this.hasFloat);
        if (!this.sceneFBO.ok) {
          destroyFBO(gl, this.sceneFBO);
          this.hasFloat = false;
          this.sceneFBO = createFBO(gl, pw, ph, true, false);
        }
        this.bloomA = createFBO(gl, bw, bh, false, this.hasFloat);
        this.bloomB = createFBO(gl, bw, bh, false, this.hasFloat);
        this.fboW = pw;
        this.fboH = ph;
      }
    }

    // ndcShiftX shifts optical center cleanly leftward when right-side HUD console is open!
    setCamera(yaw, pitch, dist, targetX, targetY, targetZ, ndcShiftX = 0, up = [0,1,0], fovY = null) {
      yaw = Number.isFinite(yaw) ? yaw : 0;
      pitch = Number.isFinite(pitch) ? Math.max(-1.15, Math.min(1.25, pitch)) : 0.23;
      dist = (Number.isFinite(dist) && dist > 1.0) ? dist : 23.0;
      targetX = Number.isFinite(targetX) ? targetX : 0;
      targetY = Number.isFinite(targetY) ? targetY : 2.5;
      targetZ = Number.isFinite(targetZ) ? targetZ : -0.5;
      ndcShiftX = Number.isFinite(ndcShiftX) ? Math.max(-0.5, Math.min(0.5, ndcShiftX)) : 0;
      this.yaw = yaw;
      this.pitch = pitch;
      this.ndcShiftX = ndcShiftX;
      const aspect = Math.max(0.25, this.cssW / Math.max(1, this.cssH));
      // Widen vertical FOV on narrow portrait phones so the full orbital ring & space station stay cleanly framed horizontally!
      const fovDeg = aspect < 1.05
        ? Math.min(64.0, Math.max(44.0, 48.0 / Math.max(0.68, aspect)))
        : (aspect < 1.25 ? 43.0 : 38.0);
      this.fovY = fovY ?? fovDeg * (Math.PI / 180);
      M4.perspective(this.projMat, this.fovY, aspect, 0.35, 160.0, ndcShiftX);

      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      this.camPos[0] = targetX + dist * cp * sy;
      this.camPos[1] = targetY + dist * sp;
      this.camPos[2] = targetZ + dist * cp * cy;

      M4.lookAt(this.viewMat, this.camPos, [targetX, targetY, targetZ], up);
      M4.mul(this.viewProj, this.projMat, this.viewMat);
    }

    project(wx, wy, wz) {
      const m = this.viewProj;
      const cx = m[0] * wx + m[4] * wy + m[8]  * wz + m[12];
      const cy = m[1] * wx + m[5] * wy + m[9]  * wz + m[13];
      const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
      if (cw <= 0.25) return null;
      const ndcX = cx / cw;
      const ndcY = cy / cw;
      const focal = (this.cssH * 0.5) / Math.tan(this.fovY * 0.5);
      return {
        x: (ndcX * 0.5 + 0.5) * this.cssW,
        y: (0.5 - ndcY * 0.5) * this.cssH,
        z: cw,
        s: focal / cw
      };
    }

    // Where a sky point is drawn now (gather applied) and where it rests (no gather).
    mapSkyPoint(nx, ny, nz, cid = null) {
      return this.applyGather(mapStarToCelestialRing(nx, ny, nz, cid, this.clusterCenters), cid);
    }

    mapSkyPointBase(nx, ny, nz, cid = null) {
      return mapStarToCelestialRing(nx, ny, nz, cid, this.clusterCenters);
    }

    mapAtlasPoint(nx, ny, nz) {
      return mapAtlasToWorld(nx, ny, nz);
    }

    // Upload ALL ~19,000 real Lean verified Truth DAG nodes + up to 16,000 real directed dependency edges
    // in their authentic atlas-branched-dag-v5 3D topology — ZERO fake smoke, 100% real mathematical structure!
    syncFullAtlas(atlasData, themeIdx) {
      if (!atlasData || !atlasData.nodes || !atlasData.nodes.length) return;
      const key = `${atlasData.truth_release_digest}:${atlasData.nodes.length}:${atlasData.edges?.length || 0}:${themeIdx}`;
      if (key === this.atlasHash) return;
      this.atlasHash = key;

      const isLight = themeIdx > 1.5;
      const isMatrix = themeIdx > 0.5 && themeIdx < 1.5;
      // Exact trureturing-pages 5-tier reuse spectrum (0 leaves -> 1-5 -> 6-63 -> 64-344 -> 345+ core amber-gold hubs!)
      const tierColors = isLight
        ? [
            [0.34, 0.45, 0.58], // 0 leaves: crisp slate-blue
            [0.16, 0.46, 0.62], // 1-5: steel-cyan
            [0.06, 0.54, 0.49], // 6-63: ink teal
            [0.03, 0.45, 0.37], // 64-344: deep emerald-teal
            [0.74, 0.44, 0.06]  // 345+ core hubs: warm architectural amber-bronze
          ]
        : isMatrix
          ? [
              [0.08, 0.44, 0.24],
              [0.12, 0.66, 0.36],
              [0.18, 0.86, 0.48],
              [0.44, 0.98, 0.64],
              [0.86, 1.00, 0.66]
            ]
          : [
              [0.55,0.69,0.87],
              [0.65,0.78,0.92],
              [0.77,0.87,1.0],
              [0.86,0.94,1.0],
              [1.00,0.98,0.93]
            ];
      const tierSizes  = [3.15, 4.05, 5.25, 7.05, 9.85];
      const tierAlphas = isLight
        ? [0.76, 0.84, 0.90, 0.95, 0.98]
        : [0.76, 0.86, 0.92, 0.96, 1.00];

      const rawNodes = atlasData.nodes;
      const nCount = Math.floor(rawNodes.length / 5);
      const nodeBuf = new Float32Array(nCount * 10);
      const worldX = new Float32Array(nCount);
      const worldY = new Float32Array(nCount);
      const worldZ = new Float32Array(nCount);
      const nodeGen = new Float32Array(nCount);
      const nodeTier = new Uint8Array(nCount);

      for (let i = 0; i < nCount; i++) {
        const o = i * 5;
        const [wx, wy, wz] = mapAtlasToWorld(rawNodes[o] / 1000, rawNodes[o + 1] / 1000, rawNodes[o + 2] / 1000);
        const meta = rawNodes[o + 4] || 0;
        const tier = Math.max(0, Math.min(4, Math.floor(meta / 100)));
        const gen = Math.max(0.01, Math.min(0.99, (meta % 100) / 99));
        worldX[i] = wx;
        worldY[i] = wy;
        worldZ[i] = wz;
        nodeGen[i] = gen;
        nodeTier[i] = tier;
        const col = tierColors[tier];
        const b = i * 10;
        nodeBuf[b]     = wx;
        nodeBuf[b + 1] = wy;
        nodeBuf[b + 2] = wz;
        nodeBuf[b + 3] = col[0];
        nodeBuf[b + 4] = col[1];
        nodeBuf[b + 5] = col[2];
        nodeBuf[b + 6] = 40.0 + tierSizes[tier]; // +40 activates crisp atlas disc mode in STAR_VS/FS!
        nodeBuf[b + 7] = tierAlphas[tier];
        nodeBuf[b + 8] = 0; // slot 0 = un-gathered native atlas coordinates
        nodeBuf[b + 9] = gen;
      }

      const rawEdges = atlasData.edges || [];
      const eCount = Math.floor(rawEdges.length / 2);
      const edgeBuf = new Float32Array(eCount * 18);
      const edgeBaseCol = isLight
        ? [0.22, 0.36, 0.46]
        : isMatrix
          ? [0.16, 0.72, 0.40]
          : [0.36, 0.56, 0.70];
      let eOut = 0;
      for (let i = 0; i < eCount; i++) {
        const u = rawEdges[i * 2];
        const v = rawEdges[i * 2 + 1];
        if (u >= nCount || v >= nCount) continue;
        const tu = nodeTier[u], tv = nodeTier[v];
        const cu = tierColors[tu], cv = tierColors[tv];
        const gEdge = Math.max(nodeGen[u], nodeGen[v]);
        const hi = (tu >= 3 || tv >= 3);
        const length = Math.hypot(worldX[u]-worldX[v], worldY[u]-worldY[v], worldZ[u]-worldZ[v]);
        const al = (isLight ? .16 : hi ? .095 : .065) / (1 + length*length*2.5);
        const mixT = hi ? 0.55 : 0.25;
        const rU = edgeBaseCol[0] * (1 - mixT) + cu[0] * mixT;
        const gU = edgeBaseCol[1] * (1 - mixT) + cu[1] * mixT;
        const bU = edgeBaseCol[2] * (1 - mixT) + cu[2] * mixT;
        const rV = edgeBaseCol[0] * (1 - mixT) + cv[0] * mixT;
        const gV = edgeBaseCol[1] * (1 - mixT) + cv[1] * mixT;
        const bV = edgeBaseCol[2] * (1 - mixT) + cv[2] * mixT;
        edgeBuf[eOut++] = worldX[u]; edgeBuf[eOut++] = worldY[u]; edgeBuf[eOut++] = worldZ[u];
        edgeBuf[eOut++] = rU; edgeBuf[eOut++] = gU; edgeBuf[eOut++] = bU; edgeBuf[eOut++] = al; edgeBuf[eOut++] = 0; edgeBuf[eOut++] = gEdge;
        edgeBuf[eOut++] = worldX[v]; edgeBuf[eOut++] = worldY[v]; edgeBuf[eOut++] = worldZ[v];
        edgeBuf[eOut++] = rV; edgeBuf[eOut++] = gV; edgeBuf[eOut++] = bV; edgeBuf[eOut++] = al; edgeBuf[eOut++] = 0; edgeBuf[eOut++] = gEdge;
      }

      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.atlasNodeVbo);
      gl.bufferData(gl.ARRAY_BUFFER, nodeBuf, gl.STATIC_DRAW);
      this.geo.atlasNodeCount = nCount;

      gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.atlasEdgeVbo);
      gl.bufferData(gl.ARRAY_BUFFER, eOut === edgeBuf.length ? edgeBuf : edgeBuf.subarray(0, eOut), gl.STATIC_DRAW);
      this.geo.atlasEdgeCount = eOut / 9;
    }

    getLanternStars() {
      return this.lanternStars || [];
    }

    // Only catalogued objects belong in the shared star buffer.
    syncTruthDag(stars, edges, clusters, nebPalette, recentByCluster, isLight, settledConjectures = [], frontier = null) {
      const conjKey = settledConjectures ? settledConjectures.length : 0;
      const palKey = nebPalette?.[0] ? nebPalette[0].join(',') : '';
      const key = `${stars?.length || 0}:${edges?.length || 0}:${recentByCluster?.size || 0}:${conjKey}:${isLight ? 1 : 0}:${palKey}:${frontier?.key || ''}`;
      // A new release can have exactly the same sample counts as the previous one.
      const source = this.starSource;
      if (key === this.starHash && source && source.stars === stars && source.edges === edges &&
          source.clusters === clusters && source.frontier === frontier?.stars &&
          source.conjectures.length === conjKey && source.conjectures.every((rec,i) => rec === settledConjectures[i])) return;
      this.starSource = {stars, edges, clusters, frontier: frontier?.stars, conjectures: settledConjectures || []};
      this.starHash = key;
      const isMatrixPal = !isLight && nebPalette?.[0] && nebPalette[0][1] > 210 && nebPalette[0][0] < 90 && nebPalette[0][2] < 160;

      this.clusterCenters = new Map();
      if (clusters && clusters.length) {
        for (const cl of clusters) {
          if (cl?.center) this.clusterCenters.set(cl.id, cl.center);
        }
      }

      const starData = [];
      const nebData = [];
      const edgeData = [];
      this.lanternStars = [];

      // 2. Real Lean Verified Truth DAG stars on the 3D Orbital Spiral Galaxies — sized & colored by real dependency tier!
      // Sorted ascending by tier (Foundations -> tier 0 leaves -> ... -> tier 4 345+ golden hubs on top!)
      const tierColors = isLight
        ? [
            [0.34, 0.45, 0.58], // 0 leaves
            [0.16, 0.46, 0.62], // 1-5
            [0.06, 0.54, 0.49], // 6-63
            [0.03, 0.45, 0.37], // 64-344
            [0.74, 0.44, 0.06]  // 345+ hubs
          ]
        : isMatrixPal
          ? [
              [0.04, 0.30, 0.12], // 0 leaves: deep CRT phosphor emerald
              [0.06, 0.56, 0.22], // 1-5: mid phosphor green
              [0.00, 0.85, 0.26], // 6-63: electric #00d944
              [0.24, 1.00, 0.48], // 64-344: bright #3dff7a
              [0.91, 1.00, 0.92]  // 345+ core hubs: incandescent Matrix white-green #e8ffea!
            ]
          : [
              [0.32, 0.44, 0.64], // 0 leaves: quiet blue stardust
              [0.40, 0.56, 0.74], // 1-5: pale sapphire
              [0.52, 0.68, 0.82], // 6-63: blue-white glow
              [0.66, 0.76, 0.86], // 64-344: soft silver-cyan
              [0.86, 0.78, 0.62]  // 345+ hubs: restrained warm white
            ];
      const tierSizes  = [1.95, 2.80, 4.10, 5.85, 8.20];
      const tierAlphas = isLight
        ? [0.64, 0.80, 0.90, 0.96, 1.00]
        : [0.22, 0.30, 0.40, 0.50, 0.62];

      const worldPts = [];
      const starBuckets = [[], [], [], [], [], []]; // 0 = Foundations belt, 1..5 = named galaxy tier 0..4
      if (stars && stars.length) {
        for (let i = 0; i < stars.length; i++) {
          const s = stars[i];
          const [wx, wy, wz] = mapStarToCelestialRing(s[0] / 1000, s[1] / 1000, s[2] / 1000, s[3], this.clusterCenters);
          worldPts.push([wx, wy, wz]);
          const isOther = s[3] === 7;
          const deg = s[5] || 1;
          const tier = (s.length > 6 && Number.isFinite(s[6]))
            ? Math.max(0, Math.min(4, s[6]))
            : (deg >= 8 ? 4 : deg >= 6 ? 3 : deg >= 4 ? 2 : deg >= 2 ? 1 : 0);
          const galCol = (nebPalette && nebPalette[s[3] % nebPalette.length]) || [128, 198, 232];
          const gen = Math.max(0.01, Math.min(0.99, (s[4] || 0) / 100));
          if (isOther) {
            const cO = isLight ? [0.28, 0.38, 0.48] : (isMatrixPal ? [0.10, 0.56, 0.30] : [0.44, 0.62, 0.78]);
            const szO = 40.0 + (tier >= 3 ? 2.6 : 1.9);
            const alO = isLight ? 0.38 : (tier >= 3 ? 0.48 : 0.32);
            const naturalAlpha = isLight || isMatrixPal ? 1 : 0.72 + gen * 0.28;
            starBuckets[0].push(wx, wy, wz, cO[0], cO[1], cO[2], szO, alO * naturalAlpha, s[3] + 1, gen);
          } else {
            const tc = tierColors[tier];
            // Gently infuse mid-tier arms (tier 1..2) with 22% of the galaxy's signature hue so every galaxy stays distinct!
            const galBlend = (tier === 1 || tier === 2) ? 0.22 : 0.0;
            const rS = tc[0] * (1 - galBlend) + (galCol[0] / 255) * galBlend;
            const gS = tc[1] * (1 - galBlend) + (galCol[1] / 255) * galBlend;
            const bS = tc[2] * (1 - galBlend) + (galCol[2] / 255) * galBlend;
            const naturalAlpha = isLight || isMatrixPal ? 1 : 0.62 + gen * 0.38;
            starBuckets[tier + 1].push(wx, wy, wz, rS, gS, bS, 40.0 + tierSizes[tier], tierAlphas[tier] * naturalAlpha, s[3] + 1, gen);
          }
        }
        for (let b = 0; b < starBuckets.length; b++) {
          const arr = starBuckets[b];
          for (let j = 0; j < arr.length; j++) starData.push(arr[j]);
        }
      }

      // 3. Cache 3D celestial ring cluster positions + ONE subtle galactic nucleus glow per galaxy (ZERO smoke/fog!)
      this.skyClusters = [];
      const clusterPosById = new Map();
      if (clusters && clusters.length) {
        for (const cl of clusters) {
          if (cl.name === 'Other') continue;
          const [cx3, cy3, cz3] = mapStarToCelestialRing(cl.center[0] / 1000, cl.center[1] / 1000, cl.center[2] / 1000, cl.id, this.clusterCenters);
          const col = (nebPalette && nebPalette[cl.id % nebPalette.length]) || [128, 198, 232];
          this.skyClusters.push({ cl, x: cx3, y: cy3, z: cz3, col, faceYaw: -(CELESTIAL_ANCHORS[cl.id]?.[0] || 0) });
          clusterPosById.set(cl.id, [cx3, cy3, cz3]);
          if (!isLight) {
            const cHalo = isMatrixPal ? [0.12, 0.62, 0.34] : [col[0] / 255 * 0.55, col[1] / 255 * 0.68, col[2] / 255 * 0.80];
            nebData.push(cx3, cy3, cz3, cHalo[0], cHalo[1], cHalo[2], 78.0, isMatrixPal ? 0.065 : 0.025, cl.id + 1, 0.05);
          }
        }
      }

      // 3B. Gentle Warm Conjecture Lantern Stars (settled proved/refuted conjectures glowing softly inside their own galaxy!)
      if (settledConjectures && settledConjectures.length && clusterPosById.size) {
        const domainToCid = (rec) => {
          const t = `${rec.area || ''} ${rec.title || ''} ${rec.enTitle || ''}`;
          if (/量子|quantum|bloch|fibonacci|entangl|fidelity|unistochastic|qubit/i.test(t)) return 1;
          if (/数论|robin|prime|zeckendorf|berstel|arith|integer/i.test(t)) return 2;
          if (/组合|graph|petersen|clique|combinator|quorum|deletion|insertion/i.test(t)) return 0;
          if (/分析|fourier|birkhoff|ergodic|limsup|diverg|heat|spectral|collision|analytic/i.test(t)) return 4;
          if (/weil|代数|bmv|gram|algebra/i.test(t)) return 5;
          if (/观察|observer|compact|locus/i.test(t)) return 6;
          return 3; // ConceptDynamics
        };
        const perCid = new Map();
        const slice = settledConjectures.slice(0, 28);
        for (let k = 0; k < slice.length; k++) {
          const rec = slice[k];
          const cid = domainToCid(rec);
          const center = clusterPosById.get(cid);
          if (!center) continue;
          const idx = perCid.get(cid) || 0;
          perCid.set(cid, idx + 1);
          const ang = idx * 2.39996 + cid * 0.9; // golden-angle gentle organic constellation spread!
          const dist = 0.45 + Math.sqrt(idx + 1) * 0.42;
          const lx = center[0] + Math.cos(ang) * dist;
          const ly = center[1] + Math.sin(ang) * dist * 0.55 + 0.12;
          const lz = center[2] + Math.sin(ang * 0.7) * 0.35;
          const isRef = rec.verdict === 'refuted';
          const lc = isLight
            ? (isRef ? [0.76, 0.38, 0.14] : [0.72, 0.52, 0.16])
            : (isRef ? [0.97, 0.74, 0.54] : [0.98, 0.88, 0.66]);
          const gen = 0.32 + (1 - k / Math.max(1, slice.length)) * 0.64; // chronological emergence along time-scrub!
          // Size 9.8..10.8 activates the delicate 4-point JWST Lantern Star shader mode!
          starData.push(lx, ly, lz, lc[0], lc[1], lc[2], isRef ? 9.8 : 10.8, isLight ? 0.64 : 0.78, cid + 1, gen);
          this.lanternStars.push({ wx: lx, wy: ly, wz: lz, cid, gen, rec });
        }
      }

      // 3C. Lean4Human ledger: settled propositions are small warm stars inside each galaxy's own
      // structure, gathered round its dependency hubs; open propositions lie unlit at its edge.
      // World positions are kept in ledger order for the HUD.
      this.frontierStars = [];
      if (frontier?.stars?.length && this.clusterCenters.size) {
        const proved = isLight ? [0.66, 0.42, 0.06] : (isMatrixPal ? [0.66, 0.96, 0.44] : [0.95, 0.79, 0.47]);
        const refuted = isLight ? [0.72, 0.34, 0.10] : (isMatrixPal ? [0.52, 0.94, 0.62] : [0.96, 0.67, 0.45]);
        const unlit = isLight ? [0.36, 0.42, 0.50] : (isMatrixPal ? [0.06, 0.40, 0.18] : [0.40, 0.48, 0.64]);
        for (const f of frontier.stars) {
          if (!f) { this.frontierStars.push(null); continue; }
          const [wx, wy, wz] = mapStarToCelestialRing(f[0], f[1], f[2], f[3], this.clusterCenters);
          this.frontierStars.push([wx, wy, wz, f[3]]);
          if (f[4] > 0) {
            const c = f[4] === 2 ? refuted : proved;
            // The latest inscriptions are large enough to take the four-point glint.
            starData.push(wx, wy, wz, c[0], c[1], c[2], 40.0 + (f[5] ? 7.4 : 2.7), isLight ? 0.90 : (f[5] ? 0.92 : 0.50), f[3] + 1, 0.955);
          } else {
            starData.push(wx, wy, wz, unlit[0], unlit[1], unlit[2], 2.5, isLight ? 0.40 : 0.36, f[3] + 1, 0.985);
          }
        }
      }

      // 4. Clean, Uncluttered Intra-Galaxy Constellation Filaments (cross-galaxy bridges stay as sweeping orbital arcs!)
      if (edges && edges.length && worldPts.length) {
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          if (e[2] === 1) continue;
          const u = e[0], v = e[1];
          const pu = worldPts[u], pv = worldPts[v];
          if (!pu || !pv) continue;
          const cu = stars[u][3], cv = stars[v][3];
          if (cu !== cv) continue;
          const length = Math.hypot(pu[0] - pv[0], pu[1] - pv[1], pu[2] - pv[2]);
          if (length > 2.35) continue;
          const gEdge = Math.max(0.02, Math.min(0.99, Math.max(stars[u][4] || 0, stars[v][4] || 0) / 100));
          const tu = (stars[u].length > 6 ? stars[u][6] : 1), tv = (stars[v].length > 6 ? stars[v][6] : 1);
          const hi = (tu >= 3 || tv >= 3);
          const col = (nebPalette && nebPalette[cu % nebPalette.length]) || [128, 198, 232];
          const al = cu === 7
            ? (isLight ? 0.06 : 0.025)
            : (hi ? (isLight ? 0.19 : 0.06) : (isLight ? 0.10 : 0.03));
          edgeData.push(
            pu[0], pu[1], pu[2], col[0] / 255, col[1] / 255, col[2] / 255, al, cu + 1, gEdge,
            pv[0], pv[1], pv[2], col[0] / 255, col[1] / 255, col[2] / 255, al, cu + 1, gEdge
          );
        }
      }

      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.starVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(starData), gl.STATIC_DRAW);
      this.geo.starCount = starData.length / 10;

      gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.nebulaVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(nebData), gl.STATIC_DRAW);
      this.geo.nebulaCount = nebData.length / 10;

      gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.dagEdgeVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(edgeData), gl.STATIC_DRAW);
      this.geo.dagEdgeCount = edgeData.length / 9;
    }

    // Model matrix that points a model's +X axis along dir, rolled by spin about that axis.
    aimMatrix(out, p, d, spin, s) {
      let rx = -d[2], rz = d[0];
      const rl = Math.hypot(rx, rz);
      if (rl < 1e-4) { rx = 1; rz = 0; } else { rx /= rl; rz /= rl; }
      const ux = -rz * d[1], uy = rz * d[0] - rx * d[2], uz = rx * d[1];
      const c = Math.cos(spin), n = Math.sin(spin);
      out[0] = d[0] * s; out[1] = d[1] * s; out[2] = d[2] * s; out[3] = 0;
      out[4] = (ux * c + rx * n) * s; out[5] = uy * c * s; out[6] = (uz * c + rz * n) * s; out[7] = 0;
      out[8] = (rx * c - ux * n) * s; out[9] = -uy * n * s; out[10] = (rz * c - uz * n) * s; out[11] = 0;
      out[12] = p[0]; out[13] = p[1]; out[14] = p[2]; out[15] = 1;
    }

    // Rebuild the mothership for the current number of discoverers and docked craft.
    setVesselCrew(crew, docked) {
      const key = crew + ':' + docked;
      if (this.vesselKey === key || !this.geo?.hullMeshes) return this.vesselMesh;
      const model = Lean4HumanFrontier.vessel(crew, docked);
      const old = this.vesselMesh;
      for (const mesh of old ? [...old.parts.map(part => part.mesh), old.light, old.berths] : []) {
        if (!mesh) continue;
        this.gl.deleteBuffer(mesh.vbo);
        this.gl.deleteBuffer(mesh.ebo);
      }
      this.vesselKey = key;
      this.vesselMesh = { ...this.geo.hullMeshes(model), lamp: model.lamp, nose: model.nose, stern: model.stern, dock: model.dock };
      return this.vesselMesh;
    }

    // Where a point of a model aimed by aimMatrix lies in the world.
    aimPoint(p, d, spin, s, local) {
      const m = this.aimScratch || (this.aimScratch = new Float32Array(16));
      this.aimMatrix(m, p, d, spin, s);
      return [0, 1, 2].map(i => m[i] * local[0] + m[4 + i] * local[1] + m[8 + i] * local[2] + m[12 + i]);
    }

    drawMesh(mesh, modelMat, accent, active, running, themeIdx, t, edgeAlpha, stationAlpha, genesisRadius = 99.0, surveyHull = false) {
      if (stationAlpha < 0.02) return;
      const gl = this.gl;
      const pp = this.pbrProg;
      gl.useProgram(pp.p);
      gl.uniformMatrix4fv(pp.u.uViewProj, false, this.viewProj);
      gl.uniformMatrix4fv(pp.u.uModel, false, modelMat);
      gl.uniform3fv(pp.u.uCamPos, this.camPos);
      gl.uniform3fv(pp.u.uAccent, accent);
      gl.uniform3fv(pp.u.uFogColor, this.fogColor);
      gl.uniform1f(pp.u.uActive, active);
      gl.uniform1f(pp.u.uRunning, running);
      gl.uniform1f(pp.u.uTheme, themeIdx);
      gl.uniform1f(pp.u.uTime, t);
      gl.uniform1f(pp.u.uStationAlpha, stationAlpha);
      gl.uniform1f(pp.u.uGenesisRadius, genesisRadius);
      gl.uniform1i(pp.u.uSurveyHull, surveyHull ? 1 : 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      gl.disableVertexAttribArray(3);
      gl.disableVertexAttribArray(4);
      gl.disableVertexAttribArray(5);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.vertCount);

      if (mesh.edgeCount > 0 && edgeAlpha * stationAlpha > 0.01) {
        const ep = this.edgeProg;
        gl.useProgram(ep.p);
        gl.uniformMatrix4fv(ep.u.uViewProj, false, this.viewProj);
        gl.uniformMatrix4fv(ep.u.uModel, false, modelMat);
        gl.uniform3fv(ep.u.uCamPos, this.camPos);
        gl.uniform3fv(ep.u.uAccent, accent);
        gl.uniform1f(ep.u.uAlpha, edgeAlpha * stationAlpha);
        gl.uniform1f(ep.u.uActive, active);
        gl.uniform1f(ep.u.uTheme, themeIdx);
        gl.uniform1f(ep.u.uGenesisRadius, genesisRadius);

        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.ebo);
        gl.disableVertexAttribArray(2);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
        gl.drawArrays(gl.LINES, 0, mesh.edgeCount);
      }
    }

    drawVolumetricPillar(x, y, z, radius, height, accent, strength, useCone = false) {
      if (strength < 0.004) return;
      const gl = this.gl;
      const vp = this.volProg;
      gl.useProgram(vp.p);
      M4.compose(this.modelMat, x, y, z, 0, 0, 0, radius, height, radius);
      gl.uniformMatrix4fv(vp.u.uViewProj, false, this.viewProj);
      gl.uniformMatrix4fv(vp.u.uModel, false, this.modelMat);
      gl.uniform3fv(vp.u.uCamPos, this.camPos);
      gl.uniform3fv(vp.u.uAccent, accent);
      gl.uniform1f(vp.u.uStrength, strength);

      const geom = (useCone && this.geo.cone) ? this.geo.cone : this.geo.vol;
      gl.bindBuffer(gl.ARRAY_BUFFER, geom.vbo);
      gl.disableVertexAttribArray(2);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      gl.drawArrays(gl.TRIANGLES, 0, geom.count);
    }

    render(params) {
      const {
        t, themeIdx, entities, activeId, focusedId, bootAge, quiet,
        stationAlpha = 1.0, galaxyAlpha = 1.0, galaxyBoost = 0.0, stationFocus = 0.0, galaxyFocused = false,
        fullAtlasAlpha = 0.0,
        sonarRadius = 0.0, sonarAlpha = 0.0,
        rheostatRevX = -2.0, rheostatStuX = 2.0,
        genesisRadius = 99.0, genesisCut = 1.05, ciLoad = 0.45,
        exposure = 1.0, vessel = null, tower = null, craft = []
      } = params;
      const gl = this.gl;
      if (this.contextLost || gl.isContextLost()) return;
      const tAnim = quiet ? 4.2 : t;
      this.detailLevel = params.detailLevel !== false;
      const isLight = themeIdx > 1.5;
      const isMatrix = themeIdx > 0.5 && themeIdx < 1.5;

      this.fogColor = isLight
        ? [0.858, 0.872, 0.888]
        : isMatrix
          ? [0.000, 0.005, 0.002]
          : [0.015, 0.024, 0.044];
      const floorCol = isLight
        ? [0.878, 0.890, 0.906]
        : isMatrix
          ? [0.000, 0.008, 0.003]
          : [0.020, 0.032, 0.052];
      const gridCol = isLight
        ? [0.54, 0.62, 0.70]
        : isMatrix
          ? [0.08, 0.92, 0.36]
          : [0.44, 0.66, 0.86];

      const drawFullQuad = () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.quad.vbo);
        gl.disableVertexAttribArray(1);
        gl.disableVertexAttribArray(2);
        gl.disableVertexAttribArray(3);
        gl.disableVertexAttribArray(4);
        gl.disableVertexAttribArray(5);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      const atlasVis = this.geo.atlasNodeCount > 0 ? Math.max(0, Math.min(1, fullAtlasAlpha)) : 0;
      const ringVis = galaxyAlpha * (1 - atlasVis);
      const drawStarBuffer = (densityDiameter = 0) => {
        const sp = this.starProg;
        gl.useProgram(sp.p);
        gl.uniformMatrix4fv(sp.u.uViewProj, false, this.viewProj);
        gl.uniform1f(sp.u.uDensityDiameter, densityDiameter);
        gl.uniform1f(sp.u.uSurveyDepth, vessel?.surveyDepth || 0);
        const panorama = params.shipView && vessel?.target.module;
        gl.uniform1f(sp.u.uDpr, this.dpr * (panorama ? (this.cssW < 680 ? .54 : .76) : 1));
        gl.uniform1f(sp.u.uAlphaMul, Math.min(1.12, ringVis));
        gl.uniform1f(sp.u.uTime, tAnim);
        gl.uniform1f(sp.u.uGenesisCut, genesisCut);
        gl.uniform1f(sp.u.uGalaxyBoost, galaxyBoost);
        gl.uniform1f(sp.u.uTheme, themeIdx);
        this.bindGather(sp);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.starVbo);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 40, 24);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 28);
        gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 40, 32);
        gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 40, 36);
        gl.drawArrays(gl.POINTS, 0, this.geo.starCount);
        gl.disableVertexAttribArray(3);
        gl.disableVertexAttribArray(4);
        gl.disableVertexAttribArray(5);
      };

      // Borrow the bloom target before the sky pass. The reduced viewport caps
      // fill cost regardless of display DPI. The sky sits behind all solid meshes.
      let densityW = 0, densityH = 0;
      if (params.shipView && this.geo.starCount && ringVis > .04 && !isLight) {
        const scale = Math.min(.25, (this.detailLevel ? 320 : 210) / this.fboH, 560 / this.fboW);
        densityW = Math.max(1, Math.round(this.fboW * scale));
        densityH = Math.max(1, Math.round(this.fboH * scale));
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
        gl.viewport(0, 0, densityW, densityH);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        drawStarBuffer(Math.min(34, densityH * (params.surveyOrbit ? .084 : .125)));
        gl.uniform1f(this.starProg.u.uDensityDiameter, 0);
      }

      // ---- PASS 1: RENDER 3-STRATA SCENE INTO HDR OFFSCREEN FBO ----
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFBO.fbo);
      gl.viewport(0, 0, this.fboW, this.fboH);
      gl.clearColor(this.fogColor[0], this.fogColor[1], this.fogColor[2], 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      // 1A. PROCEDURAL COSMIC NEBULA SKY DOME (STRATUM 3 atmospheric sky!)
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      {
        const sk = this.skyProg;
        gl.useProgram(sk.p);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
        gl.uniform1i(sk.u.uDensity, 0);
        gl.uniform2f(sk.u.uDensityScale, densityW / this.bloomA.w, densityH / this.bloomA.h);
        gl.uniform1i(sk.u.uShipView, params.shipView ? 1 : 0);
        const lamp=params.surveyOrbit && vessel && this.project(...vessel.lamp);
        if(lamp)gl.uniform4f(sk.u.uPatrol,(lamp.x-.5*this.cssW)/this.cssH,.5-lamp.y/this.cssH,
          lamp.s*vessel.scale*vessel.stern/this.cssH,params.surveyOrbit.visibility);
        else gl.uniform4f(sk.u.uPatrol,0,0,0,0);
        gl.uniform1f(sk.u.uTheme, themeIdx);
        gl.uniform1f(sk.u.uTime, tAnim);
        gl.uniform1f(sk.u.uYaw, this.yaw);
        gl.uniform1f(sk.u.uPitch, this.pitch);
        gl.uniform1f(sk.u.uGalaxyAlpha, galaxyAlpha);
        gl.uniform1f(sk.u.uGalaxyBoost, galaxyBoost);
        gl.uniform1f(sk.u.uAspect, this.cssW / this.cssH);
        gl.uniform1f(sk.u.uNdcShiftX, this.ndcShiftX || 0.0);
        drawFullQuad();
      }

      // 1A-2. TRUE 3D CYLINDRICAL MATRIX CODE-RAIN CURTAIN (ONLY in 矩阵 mode — rotates in full 3D perspective!)
      if (isMatrix && this.geo.rainWall && this.matrixAtlas) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.depthMask(false);
        const rp = this.rainProg;
        gl.useProgram(rp.p);
        gl.uniformMatrix4fv(rp.u.uViewProj, false, this.viewProj);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.matrixAtlas.tex);
        gl.uniform1i(rp.u.uAtlas, 0);
        gl.uniform1f(rp.u.uTime, tAnim);
        gl.uniform1f(rp.u.uAlpha, galaxyFocused ? 0.28 : 0.64);
        gl.uniform1f(rp.u.uGlyphCount, this.matrixAtlas.count);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.rainWall.vbo);
        gl.disableVertexAttribArray(2);
        gl.disableVertexAttribArray(3);
        gl.disableVertexAttribArray(4);
        gl.disableVertexAttribArray(5);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
        gl.drawArrays(gl.TRIANGLES, 0, this.geo.rainWall.count);
        gl.depthMask(true);
      }

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      // Pack 8 dynamic point lights for ground floor reflections
      const lPos = new Float32Array(24);
      const lCol = new Float32Array(24);
      const lPow = new Float32Array(8);
      for (let i = 0; i < Math.min(8, entities.length); i++) {
        const e = entities[i];
        lPos[i * 3] = e.x;
        lPos[i * 3 + 1] = (e.y || 0) + (e.eye ? 1.8 : 0.6);
        lPos[i * 3 + 2] = e.z;
        lCol[i * 3] = e.rgb[0] / 255;
        lCol[i * 3 + 1] = e.rgb[1] / 255;
        lCol[i * 3 + 2] = e.rgb[2] / 255;
        lPow[i] = (e.eye ? 0.55 : (e.isSel ? 2.6 : e.running ? 1.55 : 0.78)) * Math.max(stationAlpha, 0.28);
        if (e.pulse && !quiet) {
          lCol.set(e.signalColor, i*3);
          lPow[i] *= 1 + e.pulse * 1.6;
        }
      }

      // 1B. STRATUM 1 — LOWERED REFLECTIVE GROUND ABYSS FLOOR
      // CRITICAL: Never draw the floor when stationAlpha is faded out (Cosmos) OR camera is near/below y = -1.35,
      // and disable depthMask whenever floor is translucent so it can NEVER occlude the 3D scene into a black screen!
      const camAboveFloor = Math.max(0.0, Math.min(1.0, (this.camPos[1] + 1.15) / 0.85));
      const dial=params.surveyOrbit;
      const projection=dial?.visibility && !isLight ? dial.visibility*camAboveFloor : 0;
      const floorAlpha = projection ? projection*.5 : (stationAlpha > 0.06) ? (stationAlpha * camAboveFloor) : 0.0;
      if (floorAlpha > 0.02) {
        if (floorAlpha < 0.96) gl.depthMask(false);
        const fp = this.floorProg;
        gl.useProgram(fp.p);
        gl.uniformMatrix4fv(fp.u.uViewProj, false, this.viewProj);
        gl.uniform3fv(fp.u.uCamPos, this.camPos);
        gl.uniform3fv(fp.u.uFogColor, this.fogColor);
        gl.uniform3fv(fp.u.uFloorColor, floorCol);
        if(projection)gl.uniform4f(fp.u.uSurveyPlane,dial.rx*1.1,dial.rz,vessel.lamp[0],projection);
        else gl.uniform4f(fp.u.uSurveyPlane,0,0,0,0);
        gl.uniform3fv(fp.u.uGridColor, gridCol);
        gl.uniform3fv(fp.u.uLightPos, lPos);
        gl.uniform3fv(fp.u.uLightCol, lCol);
        gl.uniform1fv(fp.u.uLightPow, lPow);
        gl.uniform1f(fp.u.uTheme, themeIdx);
        gl.uniform1f(fp.u.uTime, tAnim);
        gl.uniform1f(fp.u.uStationAlpha, floorAlpha);
        gl.uniform1f(fp.u.uSonarRadius, sonarRadius);
        gl.uniform1f(fp.u.uSonarAlpha, sonarAlpha);
        gl.uniform1f(fp.u.uGenesisRadius, genesisRadius);
        gl.uniform1f(fp.u.uCiLoad, ciLoad);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.floor.vbo);
        gl.disableVertexAttribArray(1);
        gl.disableVertexAttribArray(2);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
        gl.drawArrays(gl.TRIANGLES, 0, this.geo.floor.count);
        if (floorAlpha < 0.96) gl.depthMask(true);
      }

      // 1C. STRATUM 2 — SUSPENDED FLOATING ORBITAL SPACE STATION + AKASHA EYE (y = 0.0..6.95!)
      if (stationAlpha > 0.04 || galaxyAlpha > 0.04) {
        if (stationAlpha > 0.04) {
          M4.identity(this.modelMat);
          const campusAccent = isLight ? [0.06, 0.42, 0.44] : isMatrix ? [0.16, 0.96, 0.48] : [0.46, 0.84, 0.94];
          this.drawMesh(this.geo.campus, this.modelMat, campusAccent, activeId === 'verification' ? 0.5 : stationFocus * 0.25, 0.3 + ciLoad * 0.4 + stationFocus * 0.3, themeIdx, tAnim, isLight ? 0.42 : (isMatrix ? 0.48 : 0.36), stationAlpha, genesisRadius);
          // Independent Embedded Branch A Rail (02 独立评审 · Violet-Silver) + Sliding Wiper A
          const revAccent = isLight ? [0.26, 0.22, 0.68] : isMatrix ? [0.14, 0.96, 0.56] : [0.68, 0.74, 0.98];
          const revAct = activeId === 'review' ? 1.0 : (0.25 + stationFocus * 0.45);
          if (this.geo.revRail) {
            M4.identity(this.modelMat);
            this.drawMesh(this.geo.revRail, this.modelMat, revAccent, revAct, 0.65 + stationFocus * 0.35, themeIdx, tAnim, isLight ? 0.46 : 0.48, stationAlpha, genesisRadius);
          }
          if (this.geo.wiper) {
            const rx = Math.max(-5.15, Math.min(3.35, rheostatRevX));
            M4.compose(this.modelMat, rx, 0.0, 3.08, 0, 0, 0, 1, 1, 1);
            this.drawMesh(this.geo.wiper, this.modelMat, revAccent, Math.max(0.75, revAct), 1.0, themeIdx, tAnim, 0.62, stationAlpha, genesisRadius);
          }
          // Independent Embedded Branch B Rail (06 工具与表达 · Ice-Cyan) + Sliding Wiper B
          const stuAccent = isLight ? [0.04, 0.42, 0.62] : isMatrix ? [0.28, 1.0, 0.54] : [0.48, 0.84, 0.98];
          const stuAct = activeId === 'studio' ? 1.0 : (0.25 + stationFocus * 0.45);
          if (this.geo.stuRail) {
            M4.identity(this.modelMat);
            this.drawMesh(this.geo.stuRail, this.modelMat, stuAccent, stuAct, 0.65 + stationFocus * 0.35, themeIdx, tAnim, isLight ? 0.46 : 0.48, stationAlpha, genesisRadius);
          }
          if (this.geo.wiper) {
            const sx = Math.max(-3.35, Math.min(5.15, rheostatStuX));
            M4.compose(this.modelMat, sx, 0.0, 3.88, 0, 0, 0, 1, 1, 1);
            this.drawMesh(this.geo.wiper, this.modelMat, stuAccent, Math.max(0.75, stuAct), 1.0, themeIdx, tAnim, 0.62, stationAlpha, genesisRadius);
          }
          // 6 (or 12 in dedicated 空间站 Active-Loop mode!) Physical 3D Crystalline Bridge Payload Shuttles!
          if (this.geo.shuttle && !quiet && genesisRadius > 8.0) {
            const shSpd = (0.16 + ciLoad * 0.12) * (1.0 + stationFocus * 0.55);
            const matrixSh = isMatrix ? [0.22, 1.0, 0.56] : null;
            const shuttleSpecs = [
              { x0: -3.65, z0: -0.62, x1: -1.48, z1: -0.58, ph: 0.00, col: matrixSh || [0.38, 0.90, 0.84] },
              { x0: -1.48, z0: -0.28, x1: -3.65, z1: -0.32, ph: 0.48, col: matrixSh || [0.68, 0.74, 0.96] },
              { x0:  1.48, z0: -0.62, x1:  3.65, z1: -0.58, ph: 0.22, col: matrixSh || [0.88, 0.96, 1.00] },
              { x0:  3.65, z0: -0.28, x1:  1.48, z1: -0.32, ph: 0.72, col: matrixSh || [0.54, 0.84, 0.98] },
              { x0:  5.55, z0: -1.85, x1:  5.82, z1:  1.05, ph: 0.15, col: matrixSh || [0.96, 0.80, 0.48] },
              { x0:  5.82, z0:  1.05, x1:  5.55, z1: -1.85, ph: 0.65, col: matrixSh || [0.96, 0.84, 0.56] }
            ];
            if (stationFocus > 0.15) {
              // Extra lively loop & branch-rail shuttles amplifying the 24/7 active output feel in 空间站 mode!
              shuttleSpecs.push(
                { x0: -5.30, z0: -2.40, x1: -5.85, z1:  1.35, ph: 0.30, col: matrixSh || [0.44, 0.92, 0.82] },
                { x0: -5.85, z0:  1.35, x1: -5.30, z1: -2.40, ph: 0.80, col: matrixSh || [0.68, 0.78, 0.98] },
                { x0: -3.65, z0: -0.62, x1: -1.48, z1: -0.58, ph: 0.50, col: matrixSh || [0.46, 0.96, 0.88] },
                { x0:  1.48, z0: -0.62, x1:  3.65, z1: -0.58, ph: 0.72, col: matrixSh || [0.96, 0.88, 0.56] },
                { x0: -4.25, z0:  3.08, x1:  2.80, z1:  3.08, ph: 0.12, col: matrixSh || [0.72, 0.78, 1.00] },
                { x0:  4.25, z0:  3.88, x1: -2.80, z1:  3.88, ph: 0.58, col: matrixSh || [0.48, 0.88, 1.00] }
              );
            }
            const shScale = 1.0 + stationFocus * 0.22;
            for (const sh of shuttleSpecs) {
              const u = (tAnim * shSpd + sh.ph) % 1;
              const sx = sh.x0 + (sh.x1 - sh.x0) * u;
              const sz = sh.z0 + (sh.z1 - sh.z0) * u;
              const sy = 0.28 + Math.sin(u * Math.PI) * 0.14;
              const yaw = Math.atan2(sh.z1 - sh.z0, sh.x1 - sh.x0);
              M4.compose(this.modelMat, sx, sy, sz, 0, -yaw, 0, shScale, shScale, shScale);
              this.drawMesh(this.geo.shuttle, this.modelMat, sh.col, 0.95, 1.0, themeIdx, tAnim, 0.72, stationAlpha, genesisRadius);
            }
          }
        }

        for (const e of entities) {
          // Keep Supreme Akasha Eye 100% sovereign in Cosmos, Station & Hybrid; gently fade only when flying inside a single galaxy!
          const entAlpha = e.eye ? (galaxyFocused ? stationAlpha : 1.0) : stationAlpha;
          if (entAlpha < 0.04) continue;
          const rawBoot = Math.max(0.08, Math.min(1, (bootAge - e.order * 0.025) / 0.32));
          const bootK = 1 - Math.pow(1 - rawBoot, 3);
          const accent = [e.rgb[0] / 255, e.rgb[1] / 255, e.rgb[2] / 255];
          const act = e.isSel ? 1.0 : (focusedId === e.id ? 1.0 : 0.0);
          const run = e.running ? 1.0 : 0.0;
          const signal = quiet ? 0 : (e.pulse || 0);
          const edgeA = isLight ? 0.38 : (0.36 + act * 0.32);
          const y0 = e.y || 0;
          if (!e.eye) {
            const core = e.id === 'verification';
            const speed = (.09 + .017 * e.order) * (1 + .75 * (e.load || 0));
            const a = tAnim * speed * (e.order%2 ? -1 : 1);
            const r = bootK * (core ? 1.55 : .93);
            const tint = signal > 0 ? e.signalColor : accent;
            M4.compose(this.modelMat, e.x, y0 + .22, e.z, 0, a, 0, r, 1, r);
            this.drawMesh(this.geo.dial, this.modelMat, tint, Math.max(act,signal), run, themeIdx, tAnim, .14, entAlpha, genesisRadius);
            if (core || (this.detailLevel && (e.isSel || stationFocus > .5))) {
              const scale = r * .82;
              M4.compose(this.modelMat, e.x, y0 + (core ? .85 : .5), e.z, .22, -a*2.1, .12, scale, .75, scale);
              this.drawMesh(this.geo.dial, this.modelMat, tint, act, run, themeIdx, tAnim, .12, entAlpha, genesisRadius);
            }
            if (signal > .01 || (core && run)) {
              const sweep = signal > .01 ? 1 - signal : (tAnim * .35)%1;
              M4.compose(this.modelMat, e.x, y0+.24+sweep*1.62, e.z, 0, 0, 0, r*.8, 1, r*.8);
              this.drawMesh(this.geo.scan, this.modelMat, tint, 1, run, themeIdx, tAnim, .22, entAlpha * Math.sin(sweep*Math.PI), genesisRadius);
            }
          }

          if (!e.eye && e.id !== 'verification') {
            M4.compose(this.modelMat, e.x, y0 + 0.10, e.z, 0, 0, 0, bootK, bootK, bootK);
            this.drawMesh(this.geo.plinth, this.modelMat, accent, act, run, themeIdx, tAnim, edgeA * 0.72, entAlpha, genesisRadius);
          }

          if (e.id === 'verification') {
            const scH = (0.96 + (e.hEntity - 1.44) * 0.25) * bootK;
            M4.compose(this.modelMat, e.x, y0 + 0.06, e.z, 0, tAnim * (0.05 + ciLoad * 0.06), 0, bootK, scH, bootK);
            this.drawMesh(this.geo.verification, this.modelMat, accent, Math.max(act, ciLoad * 0.45), Math.max(run, ciLoad), themeIdx, tAnim, edgeA * 1.15, entAlpha, genesisRadius);
          }
          if (e.id === 'research') {
            const fy = y0 + 1.00 * bootK + Math.sin(tAnim * 0.9) * 0.05;
            M4.compose(this.modelMat, e.x, fy, e.z, tAnim * 0.14, tAnim * 0.24, 0, bootK, bootK, bootK);
            this.drawMesh(this.geo.resShell, this.modelMat, this.geo.tints.cyan, act, run, themeIdx, tAnim, edgeA * 0.46, entAlpha, genesisRadius);
            this.drawMesh(this.geo.resCrown, this.modelMat, this.geo.tints.violet, act, run, themeIdx, tAnim, edgeA * 0.42, entAlpha, genesisRadius);
            M4.compose(this.modelMat, e.x, fy, e.z, -tAnim * 0.22, -tAnim * 0.32, 0, bootK, bootK, bootK);
            this.drawMesh(this.geo.resCore, this.modelMat, this.geo.tints.cyan, act, run, themeIdx, tAnim, edgeA, entAlpha, genesisRadius);
          } else if (this.geo.stationModels[e.id]) {
            const { parts, lift, speed } = this.geo.stationModels[e.id];
            M4.compose(this.modelMat, e.x, y0 + lift * bootK, e.z, 0, tAnim * speed, 0, bootK, bootK, bootK);
            // The breathing shell has a continuous surface with no etched panel edges.
            const edgeStrength = e.id === 'review' ? 0 : edgeA * 0.42;
            for (const { mesh, color } of parts) {
              this.drawMesh(mesh, this.modelMat, color, act, run, themeIdx, tAnim, edgeStrength, entAlpha, genesisRadius);
            }
          } else if (e.id === 'books') {
            M4.compose(this.modelMat, e.x, y0 + 0.20, e.z, 0, tAnim * 0.16, 0, bootK, bootK, bootK);
            this.drawMesh(this.geo.bookCore, this.modelMat, this.geo.tints.amber, act, run, themeIdx, tAnim, edgeA, entAlpha, genesisRadius);
            for (let lv = 0; lv < this.geo.bookPages.length; lv++) {
              const ly = y0 + (0.36 + lv * 0.185 + Math.sin(tAnim * 1.1 + lv * 0.65) * 0.028) * bootK;
              const sc = (1.0 - lv * 0.07) * bootK;
              M4.compose(this.modelMat, e.x, ly, e.z, 0, lv * 0.12 + Math.sin(tAnim * 0.35 + lv) * 0.08, 0, sc, bootK, sc);
              const pageTint = lv === 2 ? this.geo.tints.cyan : this.geo.tints.violet;
              this.drawMesh(this.geo.bookPages[lv], this.modelMat, pageTint, act, run, themeIdx, tAnim, edgeA * 0.40, entAlpha, genesisRadius);
            }
          } else if (e.id === 'studio') {
            const cy3 = y0 + 0.84 * bootK;
            M4.compose(this.modelMat, e.x, cy3, e.z, tAnim * 0.14, tAnim * 0.22, 0.18, bootK, bootK, bootK);
            this.drawMesh(this.geo.stuOuter, this.modelMat, this.geo.tints.violet, act, run, themeIdx, tAnim, edgeA * 0.40, entAlpha, genesisRadius);
            this.drawMesh(this.geo.stuTrace, this.modelMat, this.geo.tints.cyan, act, run, themeIdx, tAnim, 0, entAlpha, genesisRadius);
            M4.compose(this.modelMat, e.x, cy3, e.z, -tAnim * 0.26, -tAnim * 0.34, 0, bootK, bootK, bootK);
            this.drawMesh(this.geo.stuInner, this.modelMat, this.geo.tints.cyan, act, run, themeIdx, tAnim, edgeA * 0.42, entAlpha, genesisRadius);
          } else if (e.id === 'direction') {
            const fy = y0 + Math.sin(tAnim * 0.85) * 0.08;
            const scEye = bootK * (1.24 + galaxyBoost * 0.24 + stationFocus * 0.16);
            const eyeAct = Math.max(act, 0.70 + galaxyBoost * 0.20 + stationFocus * 0.18);
            const ringAct = Math.max(act, 0.56 + galaxyBoost * 0.18 + stationFocus * 0.16);
            M4.compose(this.modelMat, e.x, fy, e.z, 0, tAnim * 0.20, 0, scEye, scEye, scEye);
            this.drawMesh(this.geo.dirCore, this.modelMat, accent, eyeAct, 1.0, themeIdx, tAnim, edgeA * 1.35, entAlpha, genesisRadius);
            M4.compose(this.modelMat, e.x, fy, e.z, Math.sin(tAnim * 0.28) * 0.16, -tAnim * 0.24, 0, scEye, scEye, scEye);
            this.drawMesh(this.geo.dirRing, this.modelMat, accent, ringAct, 1.0, themeIdx, tAnim, edgeA * 1.18, entAlpha, genesisRadius);
          }
        }

        // Lean4Human: launch tower on the station, mothership among the galaxies, craft in flight.
        if (this.geo.tower) {
          const lamp = isMatrix ? [0.66, 1.0, 0.46] : (isLight ? [0.72, 0.46, 0.08] : this.geo.tints.amber);
          const towerAlpha = tower ? stationAlpha * (tower.alpha ?? 1) : 0;
          if (towerAlpha > 0.04) {
            const ts = tower.scale || 1;
            M4.compose(this.modelMat, tower.x, tower.y, tower.z, 0, 0, 0, ts, ts, ts);
            for (const { mesh, tint } of this.geo.tower.parts) {
              this.drawMesh(mesh, this.modelMat, this.geo.tints[tint], 0.6, 1.0, themeIdx, tAnim, isLight ? 0.30 : 0.26, towerAlpha, genesisRadius);
            }
            this.drawMesh(this.geo.tower.light, this.modelMat, lamp, 1.0, 1.0, themeIdx, tAnim, 0, towerAlpha, genesisRadius);
          }
          // The mothership and the craft use the station's own tints, panel edges and emissive gold.
          const drawHull = (hull, alpha, active) => {
            for (const { mesh, tint } of hull.parts) {
              this.drawMesh(mesh, this.modelMat, this.geo.tints[tint], active, 1.0, themeIdx, tAnim, isLight ? .26 : params.surveyOrbit ? .18 : .16, alpha, 99.0, !!params.surveyOrbit);
            }
            this.drawMesh(hull.light, this.modelMat, lamp, 1.0, 1.0, themeIdx, tAnim, 0, alpha, 99.0);
            if (hull.berths) this.drawMesh(hull.berths, this.modelMat, lamp, 1.0, 1.0, themeIdx, tAnim, 0, alpha, 99.0);
          };
          if (vessel && vessel.alpha > 0.03 && this.vesselMesh) {
            this.aimMatrix(this.modelMat, vessel.pos, vessel.dir, vessel.roll, vessel.scale);
            drawHull(this.vesselMesh, vessel.alpha, params.surveyOrbit ? .82 : .55);
            for (const probe of vessel.probes || []) {
              this.aimMatrix(this.modelMat,probe.pos,probe.dir,probe.bank,probe.scale/this.geo.cellRadius);
              drawHull(this.geo.craft,probe.alpha,probe.active?.9:.18);
            }
          }
          for (const c of craft) {
            this.aimMatrix(this.modelMat, c.pos, c.dir, c.spin, c.scale);
            drawHull(this.geo.craft, c.alpha, 0.7);
          }
        }

        // 1D. Volumetric Atmospheric Pillars + Supreme Akasha Eye Global Surveillance Cone + Soft Daylight Skylight Shafts!
        if (isLight) {
          // Soft Nordic skylight shafts descending gently from Akasha Eye in 曜白 mode (pure white architectural light!)
          gl.depthMask(false);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          const eyeEnt = entities.find(e => e.eye);
          if (eyeEnt && (!galaxyFocused || stationAlpha > 0.05)) {
            const eyeY = eyeEnt.y || 6.95;
            const ea = (galaxyFocused ? stationAlpha : 1.0);
            if (stationAlpha > 0.08) {
              this.drawVolumetricPillar(eyeEnt.x, 0.35, eyeEnt.z, 4.4 + stationFocus * 0.55, eyeY - 0.45, [1.0, 0.996, 0.988], 0.14 * ea * stationAlpha, true);
              this.drawVolumetricPillar(eyeEnt.x, 1.45, eyeEnt.z, 1.85, eyeY - 1.50, [1.0, 1.0, 1.0], 0.12 * ea * stationAlpha, true);
            }
            this.drawVolumetricPillar(eyeEnt.x, eyeY + 0.55, eyeEnt.z, 0.95, 2.40, [1.0, 0.996, 0.988], 0.10 * ea, false);
          }
          gl.depthMask(true);
        } else {
          gl.depthMask(false);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
          const ver = entities.find(e => e.id === 'verification');
          const eyeEnt = entities.find(e => e.eye);
          if (ver && stationAlpha > 0.05) {
            const vc = [ver.rgb[0] / 255, ver.rgb[1] / 255, ver.rgb[2] / 255];
            const loadBeat = 0.85 + 0.15 * Math.sin(tAnim * (1.2 + ciLoad * 2.4));
            this.drawVolumetricPillar(ver.x, (ver.y || 0) + 0.15, ver.z, 0.96, 4.4, vc, (.15 + ciLoad * .14 + (ver.pulse || 0)*.18) * loadBeat * stationAlpha);
            this.drawVolumetricPillar(ver.x, -1.35, ver.z, 0.56, 1.35, vc, (0.16 + ciLoad * 0.18) * loadBeat * stationAlpha);
          }
          if (eyeEnt && (!galaxyFocused || stationAlpha > 0.05)) {
            // Grand downward Global Surveillance Light Cone in Station/Hybrid; slender regal crown aura in Cosmos (no midair smudge!)
            const ec = isMatrix ? [0.16, 0.92, 0.46] : [0.94, 0.78, 0.44];
            const ic = isMatrix ? [0.28, 0.96, 0.56] : [0.54, 0.84, 0.96];
            const ea = (galaxyFocused ? stationAlpha : 1.0) * (1.0 + stationFocus * 0.45);
            const eyeY = eyeEnt.y || 6.95;
            if (stationAlpha > 0.08) {
              const coneW = 4.5 + stationFocus * 0.65;
              this.drawVolumetricPillar(eyeEnt.x, 0.35, eyeEnt.z, coneW, eyeY - 0.45, ec, 0.054 * ea * stationAlpha, true);
              this.drawVolumetricPillar(eyeEnt.x, 1.45, eyeEnt.z, 1.95 + stationFocus * 0.35, eyeY - 1.50, ic, 0.042 * ea * stationAlpha, true);
            } else {
              // Subtle slender zenith & nadir starlight spire strictly hugging the Akasha Eye in Cosmos
              this.drawVolumetricPillar(eyeEnt.x, eyeY - 2.25, eyeEnt.z, 1.35, 2.10, ec, 0.022 * ea, true);
            }
            // Soft ascending crown spire above Akasha Eye anchoring its celestial presence
            this.drawVolumetricPillar(eyeEnt.x, eyeY + 0.55, eyeEnt.z, 0.82, 2.35, ec, 0.032 * ea, false);
          }
          if (stationAlpha > 0.05) {
            const pL = isMatrix ? [0.12, 0.94, 0.46] : [0.38, 0.82, 0.78];
            const pR = isMatrix ? [0.20, 0.96, 0.52] : [0.46, 0.78, 0.96];
            const lift = 1.0 + stationFocus * 0.55;
            this.drawVolumetricPillar(-5.65, -1.35, -0.50, 0.42, 1.15, pL, 0.11 * lift * stationAlpha);
            this.drawVolumetricPillar( 5.65, -1.35, -0.50, 0.42, 1.15, pR, 0.11 * lift * stationAlpha);
            for (const e of entities) {
              if (e.isSel && !e.eye && e.id !== 'verification') {
                this.drawVolumetricPillar(e.x, (e.y || 0) + 0.12, e.z, 0.80, 3.2, [e.rgb[0] / 255, e.rgb[1] / 255, e.rgb[2] / 255], 0.16 * stationAlpha);
              }
            }
          }
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          gl.depthMask(true);
        }
      }

      // 1E. STRATUM 3 — REAL TRUTH DAG COSMOS (18,986-node authentic atlas-branched-dag-v5 in Cosmos; 3D Helical Ring in Hybrid/Station!)
      if (galaxyAlpha > 0.04 || fullAtlasAlpha > 0.04) {
        gl.depthMask(false);

        // 1E-A. FULL 18,986-NODE REAL TRUTH DAG ATLAS + 16,000 REAL DIRECTED DEPENDENCY EDGES (Cosmos primary mode!)
        if (atlasVis > 0.02) {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          // 16,000 real directed dependency filaments underneath the nodes
          if (this.geo.atlasEdgeCount > 0) {
            const dl = this.dagLineProg;
            gl.useProgram(dl.p);
            gl.uniformMatrix4fv(dl.u.uViewProj, false, this.viewProj);
            gl.uniformMatrix4fv(dl.u.uModel, false, this.identityMat);
            gl.uniform1f(dl.u.uAlphaMul, atlasVis);
            gl.uniform1f(dl.u.uGenesisCut, genesisCut);
            gl.uniform1f(dl.u.uGalaxyBoost, 0.0);
            gl.uniform1f(dl.u.uTheme, themeIdx);
            this.bindGather(dl);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.atlasEdgeVbo);
            gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
            gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
            gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 36, 24);
            gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 36, 28);
            gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 36, 32);
            gl.drawArrays(gl.LINES, 0, this.geo.atlasEdgeCount);
            gl.disableVertexAttribArray(3);
            gl.disableVertexAttribArray(4);
          }
          // ALL 18,986 real Lean verified theorem nodes (alpha-blended crisp circular discs sorted tier 0 -> 4!)
          const sp = this.starProg;
          gl.useProgram(sp.p);
          gl.uniformMatrix4fv(sp.u.uViewProj, false, this.viewProj);
          gl.uniform1f(sp.u.uDpr, this.dpr);
          gl.uniform1f(sp.u.uAlphaMul, atlasVis);
          gl.uniform1f(sp.u.uTime, tAnim);
          gl.uniform1f(sp.u.uGenesisCut, genesisCut);
          gl.uniform1f(sp.u.uGalaxyBoost, 0.0);
          gl.uniform1f(sp.u.uTheme, themeIdx);
          this.bindGather(sp);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.atlasNodeVbo);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
          gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 40, 24);
          gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 28);
          gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 40, 32);
          gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 40, 36);
          gl.drawArrays(gl.POINTS, 0, this.geo.atlasNodeCount);
          gl.disableVertexAttribArray(3);
          gl.disableVertexAttribArray(4);
          gl.disableVertexAttribArray(5);
        }

        // 1E-B. 3D Orbital Spiral Galaxies (Unified across Cosmos, Hybrid, Station & Single-Galaxy Focus!)
        if (ringVis > 0.03) {
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

          // Sacred counter-rotating 3D Astrolabe Meridian Rings framing the orbital galaxy plane
          if ((params.surveyOrbit || (!params.shipView && !galaxyFocused)) && this.geo.celestialRings?.count) {
            if (!isLight) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
            const dl = this.dagLineProg;
            gl.useProgram(dl.p);
            const orbit=params.surveyOrbit;
            if(orbit) M4.compose(this.modelMat,0,-.68,.32,.08,0,.105,orbit.rx/9.5,.45,orbit.rz/10.5);
            else M4.compose(this.modelMat, 0, 0, 0, 0, tAnim * 0.018, 0, 1, 1, 1);
            gl.uniformMatrix4fv(dl.u.uViewProj, false, this.viewProj);
            gl.uniformMatrix4fv(dl.u.uModel, false, this.modelMat);
            gl.uniform1f(dl.u.uAlphaMul, ringVis * (isLight ? 0.36 : orbit ? .96 : (0.76 - galaxyBoost * 0.24)));
            gl.uniform1f(dl.u.uGenesisCut, 1.05);
            gl.uniform1f(dl.u.uGalaxyBoost, 0.0);
            gl.uniform1f(dl.u.uTheme, themeIdx);
            this.bindGather(dl);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.celestialRings.vbo);
            gl.disableVertexAttribArray(3);
            gl.disableVertexAttribArray(4);
            gl.vertexAttrib1f(3, 0.0);
            gl.vertexAttrib1f(4, -0.1);
            gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
            gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
            gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
            gl.drawArrays(gl.LINES, 0, this.geo.celestialRings.count);
            if(orbit?.visibility>0) {
              const compact=this.cssW<680;
              M4.compose(this.modelMat,0,.23,-.36,.035,0,.035,orbit.rx*(compact?1.09:1.12),1,orbit.rz*(compact?1.03:1.11));
              gl.uniformMatrix4fv(dl.u.uModel,false,this.modelMat);
              gl.uniform1f(dl.u.uAlphaMul,ringVis*orbit.visibility*(isLight?.48:1));
              gl.bindBuffer(gl.ARRAY_BUFFER,this.geo.surveyDial.vbo);
              gl.vertexAttribPointer(0,3,gl.FLOAT,false,28,0);
              gl.vertexAttribPointer(1,3,gl.FLOAT,false,28,12);
              gl.vertexAttribPointer(2,1,gl.FLOAT,false,28,24);
              gl.drawArrays(gl.LINES,0,this.geo.surveyDial.count);
            }
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          }

          // Whisper-soft galactic nucleus core halo (1 tiny starlight core glow per galaxy, zero muddy fog!)
          if (this.geo.nebulaCount > 0 && !isLight) {
            const sp = this.starProg;
            gl.useProgram(sp.p);
            gl.uniformMatrix4fv(sp.u.uViewProj, false, this.viewProj);
            gl.uniform1f(sp.u.uDpr, this.dpr);
            gl.uniform1f(sp.u.uAlphaMul, Math.min(1.0, ringVis));
            gl.uniform1f(sp.u.uTime, tAnim);
            gl.uniform1f(sp.u.uGenesisCut, genesisCut);
            gl.uniform1f(sp.u.uGalaxyBoost, galaxyBoost);
            gl.uniform1f(sp.u.uTheme, themeIdx);
            this.bindGather(sp);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.nebulaVbo);
            gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
            gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
            gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 40, 24);
            gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 28);
            gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 40, 32);
            gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 40, 36);
            gl.drawArrays(gl.POINTS, 0, this.geo.nebulaCount);
            gl.disableVertexAttribArray(4);
            gl.disableVertexAttribArray(5);
          }

          // Clean, gossamer intra-galaxy DAG constellation skeleton (alpha-blended so arms stay razor-sharp!)
          if (this.geo.dagEdgeCount > 0 && !vessel?.surveyDepth) {
            const dl = this.dagLineProg;
            gl.useProgram(dl.p);
            gl.uniformMatrix4fv(dl.u.uViewProj, false, this.viewProj);
            gl.uniformMatrix4fv(dl.u.uModel, false, this.identityMat);
            gl.uniform1f(dl.u.uAlphaMul, Math.min(1.08, ringVis)*(params.surveyOrbit ? 1-.54*params.surveyOrbit.visibility : 1));
            gl.uniform1f(dl.u.uGenesisCut, genesisCut);
            gl.uniform1f(dl.u.uGalaxyBoost, galaxyBoost);
            gl.uniform1f(dl.u.uTheme, themeIdx);
            this.bindGather(dl);
            gl.bindBuffer(gl.ARRAY_BUFFER, this.geo.dagEdgeVbo);
            gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
            gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
            gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 36, 24);
            gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 36, 28);
            gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 36, 32);
            gl.drawArrays(gl.LINES, 0, this.geo.dagEdgeCount);
            gl.disableVertexAttribArray(3);
            gl.disableVertexAttribArray(4);
          }

          // Dependency-tiered orbital galaxy stars (alpha-blended crisp discs sorted tier 0 -> 4 + Conjecture Lanterns!)
          if (this.geo.starCount > 0) drawStarBuffer();
        }

        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(true);
      }

      // ---- PASS 2..5: selective high-resolution GPU bloom + ACES filmic + chromatic edge + vignette ----
      // In Cosmos mode, tighten bloom threshold so dependency-tiered star discs stay crisp while golden hubs & Akasha Eye gleam!
      const cosmosSharp = Math.max(galaxyBoost, (this.geo.atlasNodeCount > 0) ? Math.max(0, Math.min(1, fullAtlasAlpha)) : 0.0);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
      gl.viewport(0, 0, this.bloomA.w, this.bloomA.h);
      gl.useProgram(this.brightProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
      gl.uniform1i(this.brightProg.u.uTex, 0);
      gl.uniform1f(this.brightProg.u.uThreshold, isLight ? 0.94 : (0.58 + cosmosSharp * 0.20));
      drawFullQuad();

      gl.useProgram(this.blurProg.p);
      gl.uniform1i(this.blurProg.u.uTex, 0);
      for (let pass = 0; pass < (this.detailLevel ? 2 : 1); pass++) {
        const spread = pass === 0 ? 0.90 : 1.70;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomB.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
        gl.uniform2f(this.blurProg.u.uDir, spread / this.bloomA.w, 0);
        drawFullQuad();

        gl.bindFramebuffer(gl.FRAMEBUFFER, this.bloomA.fbo);
        gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
        gl.uniform2f(this.blurProg.u.uDir, 0, spread / this.bloomA.h);
        drawFullQuad();
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.fboW, this.fboH);
      gl.useProgram(this.compProg.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneFBO.tex);
      gl.uniform1i(this.compProg.u.uScene, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
      gl.uniform1i(this.compProg.u.uBloom, 1);
      gl.uniform1f(this.compProg.u.uTheme, themeIdx);
      gl.uniform1f(this.compProg.u.uTime, tAnim);
      const baseBloom = isLight ? 0.12 : (isMatrix ? 0.52 : 0.43);
      gl.uniform1f(this.compProg.u.uBloomStrength, baseBloom * (1.0 - cosmosSharp * 0.44));
      gl.uniform1f(this.compProg.u.uExposure, exposure);
      drawFullQuad();
    }
  }

  window.TrureGL = TrureGL;
})();
