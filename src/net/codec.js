// 스냅샷 바이너리: [u8 타입=1][u32 틱][f64 시간][u16 개수] + 개체별 [u16 id][f32 x,y,z][i16 qx,qy,qz,qw][u8 len][len 바이트]
export function encodeSnapshot(sim) {
  const ents = [];
  for (const e of sim.entities.values()) if (e.body) ents.push(e);
  let size = 1 + 4 + 8 + 2;
  for (const e of ents) { e.writeData(); size += 2 + 12 + 8 + 1 + e.data.length; }
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  let o = 0;
  dv.setUint8(o, 1); o += 1;
  dv.setUint32(o, sim.tick); o += 4;
  dv.setFloat64(o, sim.time); o += 8;
  dv.setUint16(o, ents.length); o += 2;
  const u8 = new Uint8Array(buf);
  for (const e of ents) {
    const c = e.cur;
    dv.setUint16(o, e.id); o += 2;
    dv.setFloat32(o, c.x); dv.setFloat32(o + 4, c.y); dv.setFloat32(o + 8, c.z); o += 12;
    dv.setInt16(o, Math.round(c.qx * 32767)); dv.setInt16(o + 2, Math.round(c.qy * 32767));
    dv.setInt16(o + 4, Math.round(c.qz * 32767)); dv.setInt16(o + 6, Math.round(c.qw * 32767)); o += 8;
    dv.setUint8(o, e.data.length); o += 1;
    u8.set(e.data, o); o += e.data.length;
  }
  return buf;
}

export function decodeSnapshot(buf) {
  const dv = new DataView(buf);
  let o = 0;
  const type = dv.getUint8(o); o += 1;
  if (type !== 1) return null;
  const tick = dv.getUint32(o); o += 4;
  const t = dv.getFloat64(o); o += 8;
  const n = dv.getUint16(o); o += 2;
  const ents = new Map();
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < n; i++) {
    const id = dv.getUint16(o); o += 2;
    const x = dv.getFloat32(o), y = dv.getFloat32(o + 4), z = dv.getFloat32(o + 8); o += 12;
    let qx = dv.getInt16(o) / 32767, qy = dv.getInt16(o + 2) / 32767, qz = dv.getInt16(o + 4) / 32767, qw = dv.getInt16(o + 6) / 32767; o += 8;
    const l = Math.hypot(qx, qy, qz, qw) || 1; qx /= l; qy /= l; qz /= l; qw /= l;
    const len = dv.getUint8(o); o += 1;
    const data = u8.slice(o, o + len); o += len;
    ents.set(id, { x, y, z, qx, qy, qz, qw, data });
  }
  return { tick, t, ents };
}
