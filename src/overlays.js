import * as THREE from 'three';
import { CONFIG } from './config.js';
import { laneRange, shieldRegion, shieldShadow, spearRegion, spearShadow, fanRegion, fanShadow } from './combatGeometry.js';

const PLANE_W = 40, PLANE_H = 8;

// 扇形楔体几何：顶点在原点，沿 local +Z（朝向）展开（非索引，逐三角形输出）
function wedgeGeometry(radius, halfAngle, segments = 28) {
  const pos = [];
  const arc = (i) => {
    const a = -halfAngle + (2 * halfAngle * i) / segments;
    pos.push(Math.sin(a) * radius, 0, Math.cos(a) * radius);
  };
  for (let i = 0; i < segments; i++) {
    pos.push(0, 0, 0);
    arc(i);
    arc(i + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

// 单位平面网格，按 (u, v, w) 摆放到投影平面上并缩放
function flatMesh(color, opacity, wireframe = false) {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, wireframe }),
  );
}

// 把网格放到投影坐标系：rotation.y = -θ 使平面法线为 w 轴、局部 +X 为 u 轴
function placeOnPlane(mesh, frame, u, v, w, width, height) {
  frame.toWorld(u, v, w, mesh.position);
  mesh.rotation.y = -frame.theta;
  mesh.scale.set(Math.max(width, 1e-3), Math.max(height, 1e-3), 1);
}

// 可视化叠加层：投影平面、攻击/防御区域的投影、碰撞体调试显示。
// 区域的投影网格与命中判定调用同一组函数，所见即所判。
export class Overlays {
  constructor(scene, world) {
    this.scene = scene;
    this.items = [];

    // 投影平面：垂直于摄像机视线、穿过玩家；三维模式显示，降维后淡出
    this.plane = new THREE.Group();
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(PLANE_W, PLANE_H),
      new THREE.MeshBasicMaterial({ color: 0x7fd0ff, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide }),
    );
    const lines = [];
    for (let x = -PLANE_W / 2; x <= PLANE_W / 2 + 1e-6; x += 4) lines.push(x, -PLANE_H / 2, 0, x, PLANE_H / 2, 0);
    for (let y = -PLANE_H / 2; y <= PLANE_H / 2 + 1e-6; y += 2) lines.push(-PLANE_W / 2, y, 0, PLANE_W / 2, y, 0);
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const grid = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.16 }));
    const border = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-PLANE_W / 2, -PLANE_H / 2, 0), new THREE.Vector3(PLANE_W / 2, -PLANE_H / 2, 0),
        new THREE.Vector3(PLANE_W / 2, PLANE_H / 2, 0), new THREE.Vector3(-PLANE_W / 2, PLANE_H / 2, 0),
      ]),
      new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.45 }),
    );
    this.plane.add(sheet, grid, border);
    this.planeMats = [sheet.material, grid.material, border.material];
    scene.add(this.plane);

    // 障碍物在投影平面上的碰撞轮廓（调试）
    this.obstacleOutlines = world.obstacles.map(() => {
      const m = flatMesh(0xffffff, 0.4, true);
      scene.add(m);
      return m;
    });

    // 玩家当前车道（w 冻结时 u 的可用范围）两端标记（调试）
    this.laneMarks = [0, 1].map(() => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 1.0, 0.08),
        new THREE.MeshBasicMaterial({ color: 0x7fd0ff, transparent: true, opacity: 0.8 }),
      );
      scene.add(m);
      return m;
    });
  }

  // 为角色创建调试碰撞体、投影轮廓，以及攻击/防御区域的三维实体与投影网格
  attach(e) {
    const def = e.def;
    const item = { e, bodyOutline: flatMesh(0xffffff, 0.55, true), area: null, shadow: null, shieldWire: null };
    this.scene.add(item.bodyOutline);

    item.collider = new THREE.Mesh(
      new THREE.BoxGeometry(e.radius * 2, e.height, e.radius * 2),
      new THREE.MeshBasicMaterial({ color: 0x39ff88, wireframe: true, transparent: true, opacity: 0.55 }),
    );
    item.collider.position.y = e.height / 2;
    e.group.add(item.collider);

    if (def.shield) {
      item.shadow = flatMesh(CONFIG.colors.defenseArea, 0.4);
      const s = def.shield;
      item.shieldWire = new THREE.Mesh(
        new THREE.BoxGeometry(s.width, s.height, s.thickness),
        new THREE.MeshBasicMaterial({ color: CONFIG.colors.defenseArea, wireframe: true, transparent: true, opacity: 0.9 }),
      );
      item.shieldWire.position.set(0, s.height / 2, s.front);
      e.group.add(item.shieldWire);
    } else if (def.spear) {
      const s = def.spear;
      item.area = new THREE.Mesh(
        new THREE.BoxGeometry(s.width, s.v1 - s.v0, s.length),
        new THREE.MeshBasicMaterial({ color: CONFIG.colors.attackArea, transparent: true, opacity: 0, depthWrite: false }),
      );
      item.area.position.set(0, (s.v0 + s.v1) / 2, s.start + s.length / 2);
      e.group.add(item.area);
      item.shadow = flatMesh(CONFIG.colors.attackArea, 0.5);
    } else if (def.fan) {
      item.area = new THREE.Mesh(
        wedgeGeometry(def.fan.radius, def.fan.halfAngle),
        new THREE.MeshBasicMaterial({ color: CONFIG.colors.attackArea, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      );
      item.area.position.y = 0.06;
      e.group.add(item.area);
      item.shadow = flatMesh(CONFIG.colors.attackArea, 0.5);
    }
    if (item.shadow) this.scene.add(item.shadow);
    this.items.push(item);
  }

  update(game) {
    const fr = game.frame, blend = game.rig.blend, debug = game.debug, p = game.player;
    const k = 1 - blend; // 1 = 三维，0 = 二维

    // 投影平面
    this.plane.visible = k > 0.02;
    if (this.plane.visible) {
      fr.toWorld(fr.u(p.pos), p.pos.y + 3, fr.w(p.pos), this.plane.position);
      this.plane.rotation.y = -fr.theta;
      this.planeMats[0].opacity = 0.07 * k;
      this.planeMats[1].opacity = 0.16 * k;
      this.planeMats[2].opacity = 0.45 * k;
    }

    // 障碍物投影轮廓
    this.obstacleOutlines.forEach((m, i) => {
      const uv = fr.obstacleUV[i];
      m.visible = debug;
      if (debug) placeOnPlane(m, fr, (uv.minU + uv.maxU) / 2, (uv.minV + uv.maxV) / 2, uv.w, uv.maxU - uv.minU, uv.maxV - uv.minV);
    });

    // 车道标记
    const showLane = debug && blend > 0.5;
    if (showLane) {
      const w = fr.w(p.pos);
      const [lo, hi] = laneRange(w, CONFIG.arena.half - p.radius, fr);
      fr.toWorld(lo, 0.5, w, this.laneMarks[0].position);
      fr.toWorld(hi, 0.5, w, this.laneMarks[1].position);
    }
    for (const m of this.laneMarks) m.visible = showLane;

    for (const it of this.items) {
      const e = it.e, def = e.def;
      it.collider.visible = debug && e.alive;
      it.bodyOutline.visible = debug && e.alive;
      if (it.bodyOutline.visible) {
        placeOnPlane(it.bodyOutline, fr, fr.u(e.pos), e.pos.y + e.height / 2, fr.w(e.pos), e.radius * 2, e.height);
      }
      if (it.shieldWire) it.shieldWire.visible = debug && e.alive;
      if (!it.shadow) continue;
      it.shadow.visible = e.alive;
      if (!e.alive) continue;

      let shadow, base;
      if (def.shield) {
        shadow = shieldShadow(shieldRegion(e), fr);
        base = 0.42;
      } else {
        const active = e.state === 'windup' || e.state === 'active';
        it.area.visible = active && k > 0.02;
        if (!active) { it.shadow.visible = false; continue; }
        const yaw = e.state === 'active' ? e.attackYaw : e.yaw;
        // 蓄力时闪烁预警，出手时实心
        const pulse = e.state === 'windup' ? 0.6 + 0.4 * (0.5 + 0.5 * Math.sin((1 - e.timer / def.windup) * 26)) : 1;
        it.area.material.opacity = 0.42 * pulse * k;
        shadow = def.spear ? spearShadow(spearRegion(e, yaw), fr) : fanShadow(fanRegion(e, yaw), fr);
        base = 0.5 * pulse;
      }
      // 投影区域：二维模式始终显示；三维下仅调试显示时半透明预览
      it.shadow.material.opacity = base * Math.max(blend, debug ? k * 0.7 : 0);
      placeOnPlane(it.shadow, fr, (shadow.minU + shadow.maxU) / 2, (shadow.minV + shadow.maxV) / 2, fr.w(e.pos), shadow.maxU - shadow.minU, shadow.maxV - shadow.minV);
    }
  }
}
