// Pure-WebGL GLB 2.0 Loader -> static { count, pos, norm, col, em } buffers

const COMP_SIZES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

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

export async function loadGlbMesh(gl, url, targetHeight = 2.45) {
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
  const posOut = [], normOut = [], colOut = [], emOut = [];
  const ID = new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);

  function visitNode(nodeIdx, parentMat) {
    const node = gltf.nodes[nodeIdx];
    let local = ID;
    if (node.matrix) local = new Float32Array(node.matrix);
    else if (node.translation || node.rotation || node.scale) {
      local = mat4FromTRS(node.translation, node.rotation, node.scale);
    }
    const world = mat4Mul(parentMat, local);

    if (node.mesh !== undefined) {
      const mesh = gltf.meshes[node.mesh];
      for (const prim of mesh.primitives) {
        if (prim.mode !== undefined && prim.mode !== 4) continue;
        if (prim.attributes.POSITION === undefined) continue;
        const posAcc = readAccessor(gltf, bin, prim.attributes.POSITION);
        const normAcc = prim.attributes.NORMAL !== undefined ? readAccessor(gltf, bin, prim.attributes.NORMAL) : null;
        const uvAcc = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.TEXCOORD_0) : null;
        const colAcc = prim.attributes.COLOR_0 !== undefined ? readAccessor(gltf, bin, prim.attributes.COLOR_0) : null;

        const mat = prim.material !== undefined ? gltf.materials[prim.material] : null;
        const pbr = mat?.pbrMetallicRoughness || {};
        const baseCol = pbr.baseColorFactor ? pbr.baseColorFactor.slice(0, 3) : [0.82, 0.80, 0.76];
        const emFactor = mat?.emissiveFactor ? Math.max(...mat.emissiveFactor) : 0;
        let texImg = null;
        if (pbr.baseColorTexture && gltf.textures) {
          const tex = gltf.textures[pbr.baseColorTexture.index];
          if (tex && tex.source !== undefined) texImg = images[tex.source];
        }

        let indices = null;
        if (prim.indices !== undefined) indices = readAccessor(gltf, bin, prim.indices).data;
        const triCount = indices ? indices.length / 3 : posAcc.count / 3;

        const xformP = (vi) => {
          const x = posAcc.data[vi * 3], y = posAcc.data[vi * 3 + 1], z = posAcc.data[vi * 3 + 2];
          return [
            world[0] * x + world[4] * y + world[8] * z + world[12],
            world[1] * x + world[5] * y + world[9] * z + world[13],
            world[2] * x + world[6] * y + world[10] * z + world[14],
          ];
        };
        const xformN = (vi) => {
          const x = normAcc.data[vi * 3], y = normAcc.data[vi * 3 + 1], z = normAcc.data[vi * 3 + 2];
          const nx = world[0] * x + world[4] * y + world[8] * z;
          const ny = world[1] * x + world[5] * y + world[9] * z;
          const nz = world[2] * x + world[6] * y + world[10] * z;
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
          const p0 = xformP(i0), p1 = xformP(i1), p2 = xformP(i2);
          let n0, n1, n2;
          if (normAcc) {
            n0 = xformN(i0); n1 = xformN(i1); n2 = xformN(i2);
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
    if (node.children) {
      for (const ch of node.children) visitNode(ch, world);
    }
  }

  const scene = gltf.scenes ? gltf.scenes[gltf.scene || 0] : null;
  const roots = scene?.nodes || [0];
  for (const r of roots) visitNode(r, ID);

  // Auto-normalize feet to y=0, center X/Z, and scale to targetHeight
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < posOut.length; i += 3) {
    const x = posOut[i], y = posOut[i + 1], z = posOut[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
  const h = Math.max(0.001, maxY - minY);
  const s = targetHeight / h;
  for (let i = 0; i < posOut.length; i += 3) {
    posOut[i] = (posOut[i] - cx) * s;
    posOut[i + 1] = (posOut[i + 1] - minY) * s;
    posOut[i + 2] = (posOut[i + 2] - cz) * s;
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
