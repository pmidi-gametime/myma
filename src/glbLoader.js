// Pure-WebGL GLB 2.0 Loader with Skinning (Idle Pose) + Static T-Pose Arm-Lowering

const COMP_SIZES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const WEAPON_MESH_NAMES = new Set(["Pistol", "Revolver", "Revolver_Small", "GrenadeLauncher", "Sword", "Shotgun", "Rifle"]);

function mat4Mul(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4FromTRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const sx = s[0], sy = s[1], sz = s[2];
  return new Float32Array([
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    t[0], t[1], t[2], 1,
  ]);
}

function readAccessor(gltf, bin, accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const nComp = TYPE_COUNTS[acc.type];
  const compSize = COMP_SIZES[acc.componentType];
  const stride = bv.byteStride || nComp * compSize;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const out = new Float32Array(acc.count * nComp);
  const norm = !!acc.normalized;

  for (let i = 0; i < acc.count; i++) {
    const off = base + i * stride;
    for (let k = 0; k < nComp; k++) {
      const p = off + k * compSize;
      let v = 0;
      if (acc.componentType === 5126) v = dv.getFloat32(p, true);
      else if (acc.componentType === 5123) v = norm ? dv.getUint16(p, true) / 65535 : dv.getUint16(p, true);
      else if (acc.componentType === 5125) v = dv.getUint32(p, true);
      else if (acc.componentType === 5121) v = norm ? dv.getUint8(p) / 255 : dv.getUint8(p);
      else if (acc.componentType === 5122) v = norm ? Math.max(-1, dv.getInt16(p, true) / 32767) : dv.getInt16(p, true);
      else if (acc.componentType === 5120) v = norm ? Math.max(-1, dv.getInt8(p) / 127) : dv.getInt8(p);
      out[i * nComp + k] = v;
    }
  }
  return { data: out, nComp, count: acc.count };
}

async function decodeImages(gltf, bin) {
  const imgs = gltf.images || [];
  const results = [];
  for (const imgDef of imgs) {
    if (imgDef.bufferView === undefined) { results.push(null); continue; }
    const bv = gltf.bufferViews[imgDef.bufferView];
    const bytes = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const blob = new Blob([bytes], { type: imgDef.mimeType || "image/png" });
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(bmp, 0, 0);
    results.push(ctx.getImageData(0, 0, bmp.width, bmp.height));
  }
  return results;
}

function sampleImage(imgData, u, v) {
  const w = imgData.width, h = imgData.height;
  const x = Math.min(w - 1, Math.max(0, Math.floor(((u % 1) + 1) % 1 * w)));
  const y = Math.min(h - 1, Math.max(0, Math.floor(((v % 1) + 1) % 1 * h)));
  const idx = (y * w + x) * 4;
  return [imgData.data[idx] / 255, imgData.data[idx + 1] / 255, imgData.data[idx + 2] / 255];
}

function pickStandingAnimation(anims) {
  if (!anims || !anims.length) return null;
  const idle = anims.find((a) => /idle/i.test(a.name || "") && !/attack|death|die|hit/i.test(a.name || ""));
  if (idle) return idle;
  const walk = anims.find((a) => /walk|run/i.test(a.name || ""));
  if (walk) return walk;
  return anims.find((a) => !/death|die|duck|roll|sit/i.test(a.name || "")) || anims[0];
}

export async function loadGlbMesh(gl, url, targetHeight = 2.85, poseMode = "idle", isProp = false) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error(`Invalid GLB magic: ${url}`);

  let gltf = null, bin = null, offset = 12;
  while (offset < buf.byteLength) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const slice = new Uint8Array(buf, offset + 8, len);
    if (type === 0x4E4F534A) gltf = JSON.parse(new TextDecoder().decode(slice));
    else if (type === 0x004E4942) bin = slice;
    offset += 8 + len;
  }
  if (!gltf || !bin) throw new Error(`Incomplete GLB chunks: ${url}`);

  const images = await decodeImages(gltf, bin);
  const nodes = gltf.nodes || [];
  const poseTRS = nodes.map((n) => ({
    t: n.translation ? [...n.translation] : [0, 0, 0],
    r: n.rotation ? [...n.rotation] : [0, 0, 0, 1],
    s: n.scale ? [...n.scale] : [1, 1, 1],
    mat: n.matrix ? new Float32Array(n.matrix) : null,
  }));

  // Apply t=0 pose of Idle/Walk, or final keyframe of Death pose
  const isDeath = poseMode === "death";
  const anim = isDeath
    ? (gltf.animations || []).find((a) => /death/i.test(a.name || "")) || pickStandingAnimation(gltf.animations)
    : pickStandingAnimation(gltf.animations);
  if (anim && anim.channels) {
    for (const ch of anim.channels) {
      const ni = ch.target?.node;
      const path = ch.target?.path;
      if (ni === undefined || !poseTRS[ni]) continue;
      const samp = anim.samplers[ch.sampler];
      if (!samp || samp.output === undefined) continue;
      const acc = readAccessor(gltf, bin, samp.output);
      if (acc.count < 1) continue;
      const kf = isDeath ? acc.count - 1 : 0;
      if (path === "translation") poseTRS[ni].t = [acc.data[kf * 3], acc.data[kf * 3 + 1], acc.data[kf * 3 + 2]];
      else if (path === "rotation") poseTRS[ni].r = [acc.data[kf * 4], acc.data[kf * 4 + 1], acc.data[kf * 4 + 2], acc.data[kf * 4 + 3]];
      else if (path === "scale") poseTRS[ni].s = [acc.data[kf * 3], acc.data[kf * 3 + 1], acc.data[kf * 3 + 2]];
      poseTRS[ni].mat = null;
    }
  }

  const ID = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  const nodeWorld = new Array(nodes.length).fill(ID);
  function computeWorld(ni, parentMat) {
    const tr = poseTRS[ni];
    const local = tr.mat || mat4FromTRS(tr.t, tr.r, tr.s);
    const w = mat4Mul(parentMat, local);
    nodeWorld[ni] = w;
    if (nodes[ni].children) {
      for (const ch of nodes[ni].children) computeWorld(ch, w);
    }
  }
  const scene = gltf.scenes ? gltf.scenes[gltf.scene || 0] : null;
  const roots = scene?.nodes || [0];
  for (const r of roots) computeWorld(r, ID);

  // Precompute skin joint matrices
  const skinMats = (gltf.skins || []).map((skin) => {
    const invArr = skin.inverseBindMatrices !== undefined ? readAccessor(gltf, bin, skin.inverseBindMatrices).data : null;
    return skin.joints.map((jNode, j) => {
      if (!invArr) return nodeWorld[jNode];
      const ibm = invArr.subarray(j * 16, j * 16 + 16);
      return mat4Mul(nodeWorld[jNode], ibm);
    });
  });

  const posOut = [], normOut = [], colOut = [], emOut = [];
  let usedSkin = false;

  for (let ni = 0; ni < nodes.length; ni++) {
    const node = nodes[ni];
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    if (WEAPON_MESH_NAMES.has(mesh.name)) continue;
    const world = nodeWorld[ni];
    const jointsMats = node.skin !== undefined ? skinMats[node.skin] : null;

    for (const prim of mesh.primitives) {
      if (prim.mode !== undefined && prim.mode !== 4) continue;
      if (prim.attributes.POSITION === undefined) continue;
      const posAcc = readAccessor(gltf, bin, prim.attributes.POSITION);
      const normAcc = prim.attributes.NORMAL !== undefined ? readAccessor(gltf, bin, prim.attributes.NORMAL) : null;
      const uvAcc = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.TEXCOORD_0) : null;
      const colAcc = prim.attributes.COLOR_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.COLOR_0) : null;
      const jntAcc = jointsMats && prim.attributes.JOINTS_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.JOINTS_0) : null;
      const wgtAcc = jointsMats && prim.attributes.WEIGHTS_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.WEIGHTS_0) : null;
      const hasSkin = !!(jointsMats && jntAcc && wgtAcc);
      if (hasSkin) usedSkin = true;

      const mat = prim.material !== undefined ? gltf.materials[prim.material] : null;
      const pbr = mat?.pbrMetallicRoughness || {};
      const baseCol = pbr.baseColorFactor ? pbr.baseColorFactor.slice(0, 3) : [0.82, 0.80, 0.76];
      const emFactor = mat?.emissiveFactor ? Math.max(...mat.emissiveFactor) : 0;
      let texImg = null;
      if (pbr.baseColorTexture && gltf.textures) {
        const tex = gltf.textures[pbr.baseColorTexture.index];
        if (tex && tex.source !== undefined) texImg = images[tex.source];
      }

      const indices = prim.indices !== undefined ? readAccessor(gltf, bin, prim.indices).data : null;
      const triCount = indices ? indices.length / 3 : posAcc.count / 3;

      const m0Buf = new Float32Array(16), m1Buf = new Float32Array(16), m2Buf = new Float32Array(16);
      const getMat = (vi, out) => {
        if (!hasSkin) return world;
        out.fill(0);
        let wSum = 0;
        for (let k = 0; k < 4; k++) {
          const w = wgtAcc.data[vi * 4 + k];
          if (w <= 0) continue;
          const jm = jointsMats[Math.round(jntAcc.data[vi * 4 + k])];
          if (!jm) continue;
          wSum += w;
          for (let e = 0; e < 16; e++) out[e] += jm[e] * w;
        }
        return wSum > 0.001 ? out : world;
      };
      const xformP = (vi, m) => {
        const x = posAcc.data[vi * 3], y = posAcc.data[vi * 3 + 1], z = posAcc.data[vi * 3 + 2];
        return [
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
        ];
      };
      const xformN = (vi, m) => {
        const x = normAcc.data[vi * 3], y = normAcc.data[vi * 3 + 1], z = normAcc.data[vi * 3 + 2];
        const nx = m[0] * x + m[4] * y + m[8] * z;
        const ny = m[1] * x + m[5] * y + m[9] * z;
        const nz = m[2] * x + m[6] * y + m[10] * z;
        const l = Math.hypot(nx, ny, nz) || 1;
        return [nx / l, ny / l, nz / l];
      };
      const vertCol = (vi) => {
        let r = baseCol[0], g = baseCol[1], b = baseCol[2];
        if (texImg && uvAcc) {
          const tc = sampleImage(texImg, uvAcc.data[vi * 2], uvAcc.data[vi * 2 + 1]);
          r *= tc[0]; g *= tc[1]; b *= tc[2];
        }
        if (colAcc) {
          r *= colAcc.data[vi * colAcc.nComp];
          g *= colAcc.data[vi * colAcc.nComp + 1];
          b *= colAcc.data[vi * colAcc.nComp + 2];
        }
        return [r, g, b];
      };

      for (let t = 0; t < triCount; t++) {
        const i0 = indices ? indices[t * 3] : t * 3;
        const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
        const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;
        const m0 = getMat(i0, m0Buf), m1 = getMat(i1, m1Buf), m2 = getMat(i2, m2Buf);
        const p0 = xformP(i0, m0), p1 = xformP(i1, m1), p2 = xformP(i2, m2);
        let n0, n1, n2;
        if (normAcc) {
          n0 = xformN(i0, m0); n1 = xformN(i1, m1); n2 = xformN(i2, m2);
        } else {
          const ux = p1[0]-p0[0], uy = p1[1]-p0[1], uz = p1[2]-p0[2];
          const vx = p2[0]-p0[0], vy = p2[1]-p0[1], vz = p2[2]-p0[2];
          let nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx;
          const l = Math.hypot(nx, ny, nz) || 1;
          n0 = n1 = n2 = [nx / l, ny / l, nz / l];
        }
        const c0 = vertCol(i0), c1 = vertCol(i1), c2 = vertCol(i2);
        posOut.push(...p0, ...p1, ...p2);
        normOut.push(...n0, ...n1, ...n2);
        colOut.push(...c0, ...c1, ...c2);
        emOut.push(emFactor, emFactor, emFactor);
      }
    }
  }

  // Auto-normalize feet to y=0, center X/Z, and scale to targetHeight
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < posOut.length; i += 3) {
    const x = posOut[i], y = posOut[i + 1], z = posOut[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
  const span = isDeath ? Math.max(0.001, maxX - minX, maxY - minY, maxZ - minZ) : Math.max(0.001, maxY - minY);
  const s = targetHeight / span;
  for (let i = 0; i < posOut.length; i += 3) {
    posOut[i] = (posOut[i] - cx) * s;
    posOut[i + 1] = (posOut[i + 1] - minY) * s;
    posOut[i + 2] = (posOut[i + 2] - cz) * s;
  }

  // Static T-pose Arm-Lowering (supports X or Z facing + auto-detects shoulder height for tall hats)
  if (!anim && !isProp) {
    let minAX = Infinity, maxAX = -Infinity, minAZ = Infinity, maxAZ = -Infinity;
    for (let i = 0; i < posOut.length; i += 3) {
      const y = posOut[i + 1];
      if (y >= 0.44 * targetHeight && y <= 0.86 * targetHeight) {
        if (posOut[i] < minAX) minAX = posOut[i];
        if (posOut[i] > maxAX) maxAX = posOut[i];
        if (posOut[i + 2] < minAZ) minAZ = posOut[i + 2];
        if (posOut[i + 2] > maxAZ) maxAZ = posOut[i + 2];
      }
    }
    const spanX = maxAX - minAX, spanZ = maxAZ - minAZ;
    const useZ = spanZ > spanX;
    const span = Math.max(spanX, spanZ);
    if (span > 0.52 * targetHeight) {
      const cOff = useZ ? 2 : 0;
      let sumY = 0, cntY = 0;
      for (let i = 0; i < posOut.length; i += 3) {
        const y = posOut[i + 1];
        if (y >= 0.44 * targetHeight && y <= 0.86 * targetHeight && Math.abs(posOut[i + cOff]) > 0.28 * targetHeight) {
          sumY += y; cntY++;
        }
      }
      const armY = cntY > 0 ? sumY / cntY : 0.70 * targetHeight;
      const shDist = 0.15 * targetHeight, blendW = 0.08 * targetHeight;
      const yLo = armY - 0.14 * targetHeight, yHi = armY + 0.14 * targetHeight;
      for (let i = 0; i < posOut.length; i += 3) {
        const c = posOut[i + cOff], y = posOut[i + 1], ac = Math.abs(c);
        if (ac > shDist && y >= yLo && y <= yHi) {
          const t = Math.min(1, (ac - shDist) / blendW);
          const sign = c < 0 ? -1 : 1;
          const ang = -sign * 1.12 * t; // ~64 deg downward around shoulder
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const pc = sign * shDist, dc = c - pc, dy = y - armY;
          posOut[i + cOff] = pc + dc * ca - dy * sa;
          posOut[i + 1] = armY + dc * sa + dy * ca;
          const nc = normOut[i + cOff], ny = normOut[i + 1];
          normOut[i + cOff] = nc * ca - ny * sa;
          normOut[i + 1] = nc * sa + ny * ca;
        }
      }
    }
  }

  const make = (arr) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
    return b;
  };
  return {
    count: posOut.length / 3,
    pos: make(posOut),
    norm: make(normOut),
    col: make(colOut),
    em: make(emOut),
  };
}
