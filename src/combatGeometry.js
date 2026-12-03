// 解析几何：障碍物投影、车道范围、各攻击/防御区域的投影与命中判定。
// 全部为基础碰撞体计算，不涉及网格。
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// 轴对齐盒子投影到 (u, v) 平面后的 AABB。w 为盒子中心的纵深，用于摆放调试轮廓
export function projectedObstacle(ob, frame) {
  const c = frame.cos, s = frame.sin;
  const cx = (ob.min.x + ob.max.x) / 2, cz = (ob.min.z + ob.max.z) / 2;
  return {
    minU: Math.min(ob.min.x * c, ob.max.x * c) + Math.min(ob.min.z * s, ob.max.z * s),
    maxU: Math.max(ob.min.x * c, ob.max.x * c) + Math.max(ob.min.z * s, ob.max.z * s),
    minV: ob.min.y,
    maxV: ob.max.y,
    top: ob.max.y,
    w: -cx * s + cz * c,
  };
}

// 纵深固定为 w 时，u 在方形场地 [-lim, lim]² 内的可用范围（二维模式下只能沿这条线移动）
export function laneRange(w, lim, frame) {
  let lo = -Infinity, hi = Infinity;
  const bound = (k, b) => {
    if (Math.abs(k) < 1e-6) return;
    const a1 = (-lim + b) / k, a2 = (lim + b) / k;
    lo = Math.max(lo, Math.min(a1, a2));
    hi = Math.min(hi, Math.max(a1, a2));
  };
  // x = u cosθ - w sinθ, z = u sinθ + w cosθ
  bound(frame.cos, w * frame.sin);
  bound(frame.sin, -w * frame.cos);
  return [lo, hi];
}

// 通用：矩形 [minU, maxU] × [minV, maxV] 与角色 (u, v) 包围盒是否重叠
function rectHitsEntity(rect, e, frame) {
  if (e.pos.y + e.height <= rect.minV || e.pos.y >= rect.maxV) return false;
  const u = frame.u(e.pos);
  return u + e.radius > rect.minU && u - e.radius < rect.maxU;
}

// ---------- 盾牌（防御区域） ----------

// 盾牌矩形：中心在身体前方 front 处，宽 width、厚 thickness；d = 朝向轴，s = 侧向轴
export function shieldRegion(e, yaw = e.yaw) {
  const s = e.def.shield, dx = Math.sin(yaw), dz = Math.cos(yaw);
  return {
    cx: e.pos.x + dx * s.front, cz: e.pos.z + dz * s.front,
    dx, dz, sx: dz, sz: -dx,
    halfW: s.width / 2, halfT: s.thickness / 2,
    v0: e.pos.y, v1: e.pos.y + s.height,
  };
}

// 盾牌在 (u, v) 平面上的投影：横向半宽 = 宽度投影 + 厚度投影
export function shieldShadow(reg, frame) {
  const cu = frame.u2(reg.cx, reg.cz);
  const a = Math.abs(reg.sx * frame.cos + reg.sz * frame.sin) * reg.halfW
          + Math.abs(reg.dx * frame.cos + reg.dz * frame.sin) * reg.halfT;
  return { minU: cu - a, maxU: cu + a, minV: reg.v0, maxV: reg.v1 };
}

// 线段 P→Q 是否穿过有向矩形（slab 法）
function segmentHitsRect(px, pz, qx, qz, reg) {
  const ddx = qx - px, ddz = qz - pz;
  const ax = px - reg.cx, az = pz - reg.cz;
  let tmin = 0, tmax = 1;
  const slab = (po, dd, h) => {
    if (Math.abs(dd) < 1e-9) return Math.abs(po) <= h;
    let t1 = (-h - po) / dd, t2 = (h - po) / dd;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmax >= tmin;
  };
  return slab(ax * reg.dx + az * reg.dz, ddx * reg.dx + ddz * reg.dz, reg.halfT)
      && slab(ax * reg.sx + az * reg.sz, ddx * reg.sx + ddz * reg.sz, reg.halfW);
}

function pathHitsInterval(a, b, lo, hi) {
  const l = Math.min(a, b), h = Math.max(a, b);
  if (h - l < 1e-6) return false;
  return Math.min(h, hi) - Math.max(l, lo) > 1e-6;
}

// 盾牌格挡判定（纯几何）：
// 在攻击球覆盖的若干高度切片上采样“砍得到的”身体表面点，检查“玩家中心 → 表面点”的路径是否穿过盾牌矩形。
// 全部被挡 → blocked；有任一路径畅通 → hit。
//   三维：表面点取身体圆柱一周，且只保留法线朝向攻击球心（60° 锥内）的点——背对攻击的一面本身被身体挡住。
//   二维：忽略 w，所有点投影到 u 轴；身体轮廓中朝向玩家一侧的边缘即可命中的表面，盾牌退化为投影区间。
const HEIGHT_SAMPLES = 9, ANGLE_SAMPLES = 24;
const FACE_COS = Math.cos(Math.PI / 3);

export function resolveShieldedAttack(e, player, center, radius, mode, frame) {
  const reg = shieldRegion(e);
  const sh = shieldShadow(reg, frame);
  const cu = frame.u2(center.x, center.z);
  const pu = frame.u2(player.pos.x, player.pos.z);
  const bu = frame.u2(e.pos.x, e.pos.z);
  const side = pu >= bu ? 1 : -1; // 二维：玩家位于身体投影的哪一侧
  let touched = false, passed = false;

  for (let k = 0; k < HEIGHT_SAMPLES; k++) {
    const v = center.y + radius * (-0.9 + 1.8 * k / (HEIGHT_SAMPLES - 1));
    if (v < e.pos.y || v > e.pos.y + e.height) continue;   // 该高度够不到身体
    const hw2 = radius * radius - (v - center.y) ** 2;
    if (hw2 <= 0) continue;
    const hw = Math.sqrt(hw2);
    const shieldHere = v >= reg.v0 && v <= reg.v1;

    if (mode === '3d') {
      for (let i = 0; i < ANGLE_SAMPLES; i++) {
        const ca = Math.cos((i * TAU) / ANGLE_SAMPLES), sa = Math.sin((i * TAU) / ANGLE_SAMPLES);
        const qx = e.pos.x + ca * e.radius, qz = e.pos.z + sa * e.radius;   // 身体表面点，外法线 (ca, sa)
        const ex = center.x - qx, ez = center.z - qz, el = Math.hypot(ex, ez);
        if (el > hw) continue;                                       // 攻击圆够不着
        if ((ca * ex + sa * ez) / (el || 1) < FACE_COS) continue;    // 表面背对攻击球心
        touched = true;
        if (!shieldHere || !segmentHitsRect(player.pos.x, player.pos.z, qx, qz, reg)) passed = true;
      }
    } else {
      const qu = bu + side * e.radius;                               // 朝向玩家一侧的轮廓边缘
      if (Math.abs(qu - cu) > hw) continue;
      touched = true;
      if (!shieldHere || !pathHitsInterval(pu, qu, sh.minU, sh.maxU)) passed = true;
    }
  }
  return !touched ? 'miss' : passed ? 'hit' : 'blocked';
}

// ---------- 长枪（攻击区域） ----------

// 从身体前方 start 处沿朝向延伸 length、宽 width、高度 [v0, v1] 的有向矩形
export function spearRegion(e, yaw = e.yaw) {
  const sp = e.def.spear, dx = Math.sin(yaw), dz = Math.cos(yaw);
  const mid = sp.start + sp.length / 2;
  return {
    cx: e.pos.x + dx * mid, cz: e.pos.z + dz * mid,
    dx, dz, halfL: sp.length / 2, halfW: sp.width / 2,
    v0: e.pos.y + sp.v0, v1: e.pos.y + sp.v1,
  };
}

// 投影后的横向半长 = 长度·|cosβ| + 宽度·|sinβ|（β 为枪的朝向与 u 轴的夹角）
export function spearShadow(reg, frame) {
  const cu = frame.u2(reg.cx, reg.cz);
  const a = Math.abs(reg.dx * frame.cos + reg.dz * frame.sin) * reg.halfL
          + Math.abs(reg.dz * frame.cos - reg.dx * frame.sin) * reg.halfW;
  return { minU: cu - a, maxU: cu + a, minV: reg.v0, maxV: reg.v1 };
}

export function spearHitsPlayer(reg, p, mode, frame) {
  if (mode === '2d') return rectHitsEntity(spearShadow(reg, frame), p, frame);
  if (p.pos.y + p.height <= reg.v0 || p.pos.y >= reg.v1) return false;
  const ax = p.pos.x - reg.cx, az = p.pos.z - reg.cz;
  const a = ax * reg.dx + az * reg.dz, b = ax * reg.dz - az * reg.dx;
  const ca = clamp(a, -reg.halfL, reg.halfL) - a, cb = clamp(b, -reg.halfW, reg.halfW) - b;
  return ca * ca + cb * cb <= p.radius * p.radius;
}

// ---------- 扇形（攻击区域） ----------

export function fanRegion(e, yaw = e.yaw) {
  const f = e.def.fan;
  return { cx: e.pos.x, cz: e.pos.z, yaw, halfAngle: f.halfAngle, radius: f.radius, v0: e.pos.y, v1: e.pos.y + f.height };
}

// 扇形投影：u 方向的前后沿。朝向与 u 轴夹角在扇形范围内时伸满半径，否则只到弧边界
export function fanShadow(reg, frame) {
  const cu = frame.u2(reg.cx, reg.cz);
  const dirU = Math.sin(reg.yaw) * frame.cos + Math.cos(reg.yaw) * frame.sin;
  const dirW = -Math.sin(reg.yaw) * frame.sin + Math.cos(reg.yaw) * frame.cos;
  const psi = Math.atan2(dirW, dirU);
  const reach = (from) => {
    const d = Math.abs(wrapAngle(psi - from));
    return d <= reg.halfAngle ? 1 : Math.cos(d - reg.halfAngle);
  };
  return {
    minU: Math.min(cu, cu - reg.radius * reach(Math.PI)),
    maxU: Math.max(cu, cu + reg.radius * reach(0)),
    minV: reg.v0, maxV: reg.v1,
  };
}

function inFan(qx, qz, reg) {
  const dx = qx - reg.cx, dz = qz - reg.cz;
  if (dx * dx + dz * dz > reg.radius * reg.radius) return false;
  return Math.abs(wrapAngle(Math.atan2(dx, dz) - reg.yaw)) <= reg.halfAngle;
}

export function fanHitsPlayer(reg, p, mode, frame) {
  if (mode === '2d') return rectHitsEntity(fanShadow(reg, frame), p, frame);
  if (p.pos.y + p.height <= reg.v0 || p.pos.y >= reg.v1) return false;
  // 用角色圆周上的采样点近似圆柱
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    if (inFan(p.pos.x + Math.cos(a) * p.radius, p.pos.z + Math.sin(a) * p.radius, reg)) return true;
  }
  return false;
}
