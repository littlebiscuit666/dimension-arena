import * as THREE from 'three';
import { CONFIG } from './config.js';
import { laneRange } from './combatGeometry.js';

// 角色的 pos 是脚底位置；碰撞体按竖直圆柱处理（近似为 AABB）
export function createCharacter({ kind = 'player', def = CONFIG.player }) {
  const { radius, height } = def;
  const group = new THREE.Group();
  const material = new THREE.MeshLambertMaterial({ color: def.color, transparent: true, opacity: 1, emissive: 0x000000 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(radius, height - radius * 2, 6, 18), material);
  body.position.y = height / 2;

  // 朝向标记：local +Z 为正面
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  nose.position.set(0, height * 0.65, radius);

  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 1.25, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.02;
  blob.renderOrder = 1;
  group.add(body, nose, blob);

  let sword = null, hpBar = null, hpFill = null;
  let shieldMesh = null, shieldMat = null, spearPivot = null;

  if (kind === 'player') {
    // 剑：挂在角色右侧的枢轴上，攻击时绕枢轴挥动
    sword = new THREE.Group();
    sword.position.set(radius * 0.7, height * 0.45, 0);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.2), new THREE.MeshLambertMaterial({ color: 0xe6eef5 }));
    blade.position.z = 0.8;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.08), new THREE.MeshLambertMaterial({ color: 0xc9a227 }));
    guard.position.z = 0.2;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.35), new THREE.MeshLambertMaterial({ color: 0x6b4a2b }));
    sword.add(blade, guard, handle);
    sword.rotation.y = 0.7;
    group.add(sword);
  } else {
    // 头顶血条（始终面向摄像机，穿透显示）
    hpBar = new THREE.Group();
    hpBar.position.y = height + 0.6;
    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x0b1020, depthTest: false, transparent: true, opacity: 0.9 }),
    );
    bg.renderOrder = 20;
    hpFill = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.08), new THREE.MeshBasicMaterial({ color: 0xff5a5a, depthTest: false }));
    hpFill.position.z = 0.01;
    hpFill.renderOrder = 21;
    hpBar.add(bg, hpFill);
    group.add(hpBar);

    if (kind === 'knight') {
      // 盾牌：独立的碰撞体，位于身体前方，黄色 = 防御区域
      const s = def.shield;
      shieldMat = new THREE.MeshLambertMaterial({ color: CONFIG.colors.defenseArea, emissive: 0x000000, transparent: true });
      shieldMesh = new THREE.Mesh(new THREE.BoxGeometry(s.width, s.height, s.thickness), shieldMat);
      shieldMesh.position.set(0, s.height / 2, s.front);
      group.add(shieldMesh);
    } else if (kind === 'lancer') {
      // 长枪：枢轴在 hand 处，蓄力后向前突刺；静止时略向身后收
      spearPivot = new THREE.Group();
      spearPivot.position.set(radius * 0.7, 1.1, -0.6);
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.0), new THREE.MeshLambertMaterial({ color: 0xd8dde5 }));
      shaft.position.z = 1.5;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.4, 8), new THREE.MeshLambertMaterial({ color: 0xb8c0cc }));
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 3.15;
      spearPivot.add(shaft, tip);
      group.add(spearPivot);
    } else if (kind === 'behemoth') {
      const shell = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.3, 0.6), new THREE.MeshLambertMaterial({ color: 0x8a4a1f }));
      shell.position.set(0, 1.7, -0.45);
      const clawMat = new THREE.MeshLambertMaterial({ color: 0xf2c29b });
      const clawL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.9), clawMat);
      clawL.position.set(-0.8, 0.9, 0.55);
      const clawR = clawL.clone();
      clawR.position.x = 0.8;
      group.add(shell, clawL, clawR);
    }
  }

  return {
    kind, def, group, body, nose, blob, material, sword, hpBar, hpFill,
    shieldMesh, shieldMat, spearPivot,
    radius, height, hp: def.hp, maxHp: def.hp,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), knock: new THREE.Vector3(),
    facing: new THREE.Vector3(0, 0, -1), steer: new THREE.Vector3(),
    yaw: 0, attackYaw: 0, grounded: false, hitWall: null, alive: true,
    state: 'chase', timer: 0, attackCooldown: 0, jumpCooldown: 0,
    flash: 0, shieldFlash: 0, deathTimer: 0, invuln: 0, attackAnim: 1, hitDone: false,
  };
}

export function integrate(e, dt) {
  e.vel.y -= CONFIG.gravity * dt;
  e.pos.addScaledVector(e.vel, dt);
  // 击退单独存放在 knock 中并指数衰减，不会被移动输入立即覆盖
  e.pos.addScaledVector(e.knock, dt);
  e.knock.multiplyScalar(Math.exp(-8 * dt));
  e.grounded = false;
  e.hitWall = null;
  if (e.pos.y <= 0) {
    e.pos.y = 0;
    if (e.vel.y < 0) e.vel.y = 0;
    e.grounded = true;
  }
}

// 角色之间的软分离（每帧只消除一部分重叠，避免完全重叠时瞬间炸开）。
// 三维：XZ 平面圆柱；二维：忽略纵深 w，在 (u, y) 平面上按 AABB 推开
const SEPARATION_SOFTNESS = 0.25;

export function separateEntities(list, mode, frame) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.pos.y >= b.pos.y + b.height || b.pos.y >= a.pos.y + a.height) continue; // 竖直方向不重叠

      if (mode === '3d') {
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const minD = a.radius + b.radius, d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2);
        const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
        const push = (minD - d) * 0.5 * SEPARATION_SOFTNESS;
        a.pos.x -= nx * push; a.pos.z -= nz * push;
        b.pos.x += nx * push; b.pos.z += nz * push;
      } else {
        const ua = frame.u(a.pos), ub = frame.u(b.pos);
        const ox = Math.min(ua + a.radius, ub + b.radius) - Math.max(ua - a.radius, ub - b.radius);
        const oy = Math.min(a.pos.y + a.height, b.pos.y + b.height) - Math.max(a.pos.y, b.pos.y);
        if (ox <= 0 || oy <= 0) continue;
        if (ox <= oy) {
          const s = ub >= ua ? 1 : -1, push = ox * 0.5 * SEPARATION_SOFTNESS;
          a.pos.addScaledVector(frame.r, -s * push);
          b.pos.addScaledVector(frame.r, s * push);
        } else {
          const push = oy * 0.5 * SEPARATION_SOFTNESS;
          if (a.pos.y <= b.pos.y) { a.pos.y -= push; b.pos.y += push; }
          else { a.pos.y += push; b.pos.y -= push; }
        }
      }
    }
  }
}

// 与障碍物和场地边界的碰撞
export function collideWorld(e, mode, obstacles, frame) {
  if (mode === '2d') { collideProjected(e, frame); return; }
  const r = e.radius, h = e.height;
  for (const ob of obstacles) {
    if (e.pos.x + r <= ob.min.x || e.pos.x - r >= ob.max.x) continue;
    if (e.pos.y + h <= ob.min.y || e.pos.y >= ob.max.y) continue;
    if (e.pos.z + r <= ob.min.z || e.pos.z - r >= ob.max.z) continue;

    // 最小穿透轴分离
    let axis = 'x', sign = -1, best = Infinity;
    const consider = (ax, sg, amount) => { if (amount > 0 && amount < best) { best = amount; axis = ax; sign = sg; } };
    consider('x', -1, e.pos.x + r - ob.min.x);
    consider('x', 1, ob.max.x - (e.pos.x - r));
    consider('y', 1, ob.max.y - e.pos.y);
    consider('y', -1, e.pos.y + h - ob.min.y);
    consider('z', -1, e.pos.z + r - ob.min.z);
    consider('z', 1, ob.max.z - (e.pos.z - r));

    if (axis === 'y') {
      if (sign > 0) {
        e.pos.y = ob.max.y;
        if (e.vel.y < 0) e.vel.y = 0;
        e.grounded = true;
      } else {
        e.pos.y = ob.min.y - h;
        if (e.vel.y > 0) e.vel.y = 0;
      }
    } else {
      e.pos[axis] += sign * best;
      e.vel[axis] = 0;
      e.knock[axis] = 0;
      e.hitWall = ob;
    }
  }

  const lim = CONFIG.arena.half - r;
  e.pos.x = THREE.MathUtils.clamp(e.pos.x, -lim, lim);
  e.pos.z = THREE.MathUtils.clamp(e.pos.z, -lim, lim);
}

function pushAlongU(e, frame, amount) {
  e.pos.addScaledVector(frame.r, amount);
  e.vel.addScaledVector(frame.r, -e.vel.dot(frame.r));
  e.knock.addScaledVector(frame.r, -e.knock.dot(frame.r));
}

// 二维模式：障碍物按 (u, v) 投影参与碰撞（忽略纵深）；场地边界按当前车道的 u 范围夹紧，w 保持不变
function collideProjected(e, frame) {
  const r = e.radius, h = e.height;
  for (const ob of frame.obstacleUV) {
    const u = frame.u(e.pos);
    if (u + r <= ob.minU || u - r >= ob.maxU) continue;
    if (e.pos.y + h <= ob.minV || e.pos.y >= ob.maxV) continue;

    const duL = u + r - ob.minU, duR = ob.maxU - (u - r);
    const dvT = ob.maxV - e.pos.y, dvB = e.pos.y + h - ob.minV;
    if (dvT <= duL && dvT <= duR) {
      e.pos.y = ob.maxV;
      if (e.vel.y < 0) e.vel.y = 0;
      e.grounded = true;
    } else if (dvB <= duL && dvB <= duR) {
      e.pos.y = ob.minV - h;
      if (e.vel.y > 0) e.vel.y = 0;
    } else if (duL < duR) {
      pushAlongU(e, frame, -duL);
      e.hitWall = ob;
    } else {
      pushAlongU(e, frame, duR);
      e.hitWall = ob;
    }
  }

  const w = frame.w(e.pos);
  const [lo, hi] = laneRange(w, CONFIG.arena.half - r, frame);
  frame.toWorld(THREE.MathUtils.clamp(frame.u(e.pos), lo, hi), e.pos.y, w, e.pos);
}

// 攻击/索敌距离：二维模式忽略纵深 w
export function combatDistance(a, b, mode, frame) {
  const dy = (a.pos.y + a.height / 2) - (b.pos.y + b.height / 2);
  let horizontal;
  if (mode === '3d') {
    const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z;
    horizontal = dx * dx + dz * dz;
  } else {
    const du = frame.u(a.pos) - frame.u(b.pos);
    horizontal = du * du;
  }
  return Math.sqrt(horizontal + dy * dy);
}
