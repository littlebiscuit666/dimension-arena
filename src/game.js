import * as THREE from 'three';
import { CONFIG, getEnemyDef } from './config.js';
import { createWorld } from './world.js';
import { createCharacter, integrate, separateEntities, collideWorld } from './entities.js';
import { Input } from './input.js';
import { CameraRig } from './cameraRig.js';
import { ProjectionFrame } from './frame.js';
import { updateEnemy } from './enemyAI.js';
import { HUD } from './hud.js';
import { Overlays } from './overlays.js';
import { resolveShieldedAttack } from './combatGeometry.js';

const P = CONFIG.player;
const ATTACK_FX_TIME = 0.18;
const DEATH_TIME = 0.35;
// 敌人刷新点；小兵分布在不同的纵深位置，三种特殊敌人各一个
const ENEMY_SPAWNS = [
  { type: 'grunt', x: -8, z: -12 }, { type: 'grunt', x: 10, z: -9 }, { type: 'grunt', x: 12, z: -3 },
  { type: 'grunt', x: -11, z: 4 }, { type: 'grunt', x: 6, z: 11 },
  { type: 'knight', x: -15, z: -3 },
  { type: 'lancer', x: 15, z: 0 },
  { type: 'behemoth', x: 0, z: -17 },
];
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const { lerp, clamp } = THREE.MathUtils;

export class Game {
  constructor(host) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(CONFIG.colors.background);
    this.scene.fog = new THREE.Fog(CONFIG.colors.background, 45, 130);
    this.world = createWorld(this.scene);

    this.input = new Input(this.renderer.domElement);
    this.rig = new CameraRig();
    this.frame = new ProjectionFrame();
    this.hud = new HUD();
    this.debug = true;

    this.player = createCharacter({ kind: 'player', def: P });
    this.scene.add(this.player.group);
    this.enemies = ENEMY_SPAWNS.map(({ type, x, z }) => {
      const e = createCharacter({ kind: type, def: getEnemyDef(type) });
      e.spawn = new THREE.Vector3(x, 0, z);
      this.scene.add(e.group);
      return e;
    });

    // 可视化叠加层：投影平面、区域投影、碰撞体调试
    this.overlays = new Overlays(this.scene, this.world);
    this.overlays.attach(this.player);
    for (const e of this.enemies) this.overlays.attach(e);

    // 攻击范围的瞬时闪光球
    this.attackFx = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.attackFx.visible = false;
    this.scene.add(this.attackFx);
    this.attackFxTimer = 0;

    this.raycaster = new THREE.Raycaster();
    this.aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.aimPoint = new THREE.Vector3();
    this.tmp = new THREE.Vector3();

    this.mode = '3d';
    this.state = 'playing';
    this.jumpRequested = false;
    this.fps = 60;

    this.hud.onReset(() => this.reset());
    this.hud.onDebug((v) => { this.debug = v; });
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.clock = new THREE.Clock();
    this.reset();
  }

  start() {
    this.renderer.setAnimationLoop(() => this.tick());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.rig.resize(w, h);
  }

  reset() {
    const p = this.player;
    p.pos.set(0, 0, 0);
    p.vel.set(0, 0, 0);
    p.knock.set(0, 0, 0);
    p.facing.set(0, 0, -1);
    p.hp = p.maxHp;
    p.alive = true;
    p.invuln = 0;
    p.attackCooldown = 0;
    p.attackAnim = 1;
    p.hitWall = null;
    p.group.visible = true;
    p.group.scale.setScalar(1);

    for (const e of this.enemies) {
      e.pos.copy(e.spawn);
      e.vel.set(0, 0, 0);
      e.knock.set(0, 0, 0);
      e.hp = e.maxHp;
      e.alive = true;
      e.state = 'chase';
      e.timer = 0;
      e.attackCooldown = 0.8 + Math.random() * 0.8;
      e.jumpCooldown = 0;
      e.flash = 0;
      e.shieldFlash = 0;
      e.deathTimer = 0;
      e.steer.set(0, 0, 0);
      e.yaw = Math.atan2(-e.spawn.x, -e.spawn.z); // 面向玩家出生点
      e.attackYaw = e.yaw;
      e.hitDone = false;
      e.group.visible = true;
      e.group.scale.setScalar(1);
    }

    this.mode = '3d';
    this.rig.reset(p.pos);
    this.frame.setAngle(0, this.world.obstacles);
    this.state = 'playing';
    this.jumpRequested = false;
    this.stats = { lastHits: 0, lastBlocks: 0, multiHits: 0, blocks: 0 };
    this.attackFxTimer = 0;
    this.attackFx.visible = false;
    this.hud.hideOverlay();
  }

  tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.fps += (1 / Math.max(dt, 1e-4) - this.fps) * 0.08;

    this.handlePresses();

    // 右键拖动旋转摄像机；仅三维模式响应，二维下投影角已锁定
    const drag = this.input.consumeDrag();
    if (this.mode === '3d') {
      if (drag.dx || drag.dy) this.rig.rotate(drag.dx, drag.dy);
      // 投影平面始终垂直于当前视线
      if (this.frame.theta !== this.rig.yaw) this.frame.setAngle(this.rig.yaw, this.world.obstacles);
    }

    if (this.state === 'playing') {
      this.updatePlayer(dt);
      for (const e of this.enemies) updateEnemy(e, this, dt);
      this.updatePhysics(dt);
      this.updateTimers(dt);
    }

    const camera = this.rig.update(dt, this.player.pos, this.mode, this.scene.fog, this.frame);
    this.world.setBlend(this.rig.blend);
    this.updateVisuals(dt, camera);
    this.overlays.update(this);
    this.renderer.render(this.scene, camera);
    this.hud.update(this, camera, dt);
    this.input.endFrame();
  }

  handlePresses() {
    if (this.input.consumePress('KeyR')) { this.reset(); return; }
    if (this.input.consumePress('KeyQ') && this.state === 'playing') this.toggleDimension();
    if (this.input.consumePress('Space')) this.jumpRequested = true;
  }

  toggleDimension() {
    this.mode = this.mode === '3d' ? '2d' : '3d';
    if (this.mode === '2d') {
      // 降维：以当前视线朝向锁定投影角（frame 不再更新），冻结纵深 w，
      // 只清掉沿 w 轴的速度/击退分量，位置本身保留；朝向吸附到 u 轴左右
      for (const e of [this.player, ...this.enemies]) {
        e.vel.addScaledVector(this.frame.n, -e.vel.dot(this.frame.n));
        e.knock.addScaledVector(this.frame.n, -e.knock.dot(this.frame.n));
      }
      const s = Math.sign(this.player.facing.dot(this.frame.r)) || 1;
      this.player.facing.copy(this.frame.r).multiplyScalar(s);
    }
    // 升维：解除纵深约束，位移保留，投影角重新跟随摄像机
    this.hud.flashDimension();
  }

  updatePlayer(dt) {
    const p = this.player, mode = this.mode, fr = this.frame;

    // 鼠标瞄准决定朝向（二维下只取 u 轴左右）
    if (this.input.mouseSeen) {
      this.raycaster.setFromCamera(this.input.mouseNdc, this.rig.active);
      this.aimPlane.constant = -(p.pos.y + p.height * 0.5);
      // 正交侧视时视线与瞄准面平行、不会相交，直接取射线起点的横向位置
      if (!this.raycaster.ray.intersectPlane(this.aimPlane, this.aimPoint)) this.aimPoint.copy(this.raycaster.ray.origin);
      if (mode === '2d') {
        const du = fr.u2(this.aimPoint.x - p.pos.x, this.aimPoint.z - p.pos.z);
        if (Math.abs(du) > 0.4) p.facing.copy(fr.r).multiplyScalar(Math.sign(du));
      } else {
        const dx = this.aimPoint.x - p.pos.x, dz = this.aimPoint.z - p.pos.z;
        if (dx * dx + dz * dz > 0.04) p.facing.set(dx, 0, dz).normalize();
      }
    }

    // 移动：三维为摄像机相对方向（W 沿视线水平前方），二维只沿 u 轴
    const rt = (this.input.isDown('KeyD') ? 1 : 0) - (this.input.isDown('KeyA') ? 1 : 0);
    const fw = (this.input.isDown('KeyW') ? 1 : 0) - (this.input.isDown('KeyS') ? 1 : 0);
    if (mode === '2d') {
      p.vel.x = fr.r.x * rt * P.speed;
      p.vel.z = fr.r.z * rt * P.speed;
    } else {
      const mx = -fr.n.x * fw + fr.r.x * rt, mz = -fr.n.z * fw + fr.r.z * rt;
      const len = Math.hypot(mx, mz);
      p.vel.x = len ? mx / len * P.speed : 0;
      p.vel.z = len ? mz / len * P.speed : 0;
    }

    if (this.jumpRequested) {
      this.jumpRequested = false;
      if (p.grounded) { p.vel.y = P.jump; p.grounded = false; }
    }

    p.attackCooldown -= dt;
    if (this.input.attackHeld) this.tryAttack();
  }

  tryAttack() {
    const p = this.player, mode = this.mode, fr = this.frame;
    if (!p.alive || p.attackCooldown > 0) return;
    p.attackCooldown = P.attackCooldown;
    p.attackAnim = 0;

    // 攻击球心在角色面前
    const center = this.tmp.set(p.pos.x + p.facing.x * P.attackOffset, p.pos.y + p.height / 2, p.pos.z + p.facing.z * P.attackOffset);
    const cx = center.x, cy = center.y, cz = center.z;
    const reach = P.attackRange;

    let hits = 0, blocks = 0;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      // 到敌人中轴线的最近点；二维模式忽略纵深 w → 投影重叠的敌人都会被命中
      const ny = clamp(cy, e.pos.y + e.radius, e.pos.y + e.height - e.radius);
      const lat = mode === '3d' ? Math.hypot(cx - e.pos.x, cz - e.pos.z) : fr.u2(cx - e.pos.x, cz - e.pos.z);
      if (Math.hypot(lat, cy - ny) > reach + e.radius) continue;

      // 持盾敌人：按盾牌投影与攻击方向做几何格挡判定
      if (e.def.shield) {
        const result = resolveShieldedAttack(e, p, center, reach, mode, fr);
        if (result === 'miss') continue;
        if (result === 'blocked') { blocks++; this.onBlocked(e); continue; }
      }
      this.hitEnemy(e);
      hits++;
    }

    this.stats.lastHits = hits;
    this.stats.lastBlocks = blocks;
    if (hits >= 2) {
      this.stats.multiHits++;
      this.hud.float(this.tmp.set(p.pos.x, p.pos.y + p.height + 0.6, p.pos.z), `×${hits} 多重命中!`, 'multi');
    }

    this.attackFx.position.set(cx, cy, cz);
    this.attackFx.visible = true;
    this.attackFxTimer = ATTACK_FX_TIME;
  }

  onBlocked(e) {
    e.shieldFlash = 0.18;
    this.stats.blocks++;
    const s = e.def.shield;
    this.hud.float(this.tmp.set(e.pos.x + Math.sin(e.yaw) * s.front, e.pos.y + s.height * 0.7, e.pos.z + Math.cos(e.yaw) * s.front), '格挡', 'block');
  }

  hitEnemy(e) {
    e.hp -= P.damage;
    e.flash = 0.12;
    this.hud.float(this.tmp.set(e.pos.x, e.pos.y + e.height + 0.2, e.pos.z), `-${P.damage}`);

    // 击退：沿玩家→敌人方向水平推开（二维下沿 u 轴），并给一点上抛；霸体敌人几乎不受影响
    const p = this.player, fr = this.frame, armor = !!e.def.armor;
    let kx, kz;
    if (this.mode === '3d') {
      kx = e.pos.x - p.pos.x;
      kz = e.pos.z - p.pos.z;
    } else {
      const s = Math.sign(fr.u2(e.pos.x - p.pos.x, e.pos.z - p.pos.z)) || 1;
      kx = fr.r.x * s;
      kz = fr.r.z * s;
    }
    const len = Math.hypot(kx, kz) || 1;
    const force = armor ? 2 : 7;
    e.vel.x += kx / len * force;
    e.vel.z += kz / len * force;
    e.vel.y += armor ? 0.5 : 3;
    if (!armor) {
      e.state = 'stun';
      e.timer = e.def.stun;
    }

    if (e.hp <= 0) {
      e.alive = false;
      e.deathTimer = DEATH_TIME;
      this.hud.float(this.tmp.set(e.pos.x, e.pos.y + e.height + 0.8, e.pos.z), 'KO', 'ko');
      if (this.enemies.every((x) => !x.alive)) {
        this.state = 'win';
        this.hud.showOverlay('胜利！', '所有敌人已被击败');
      }
    }
  }

  damagePlayer(enemy) {
    const p = this.player;
    if (!p.alive || p.invuln > 0) return;
    const dmg = enemy.def.damage;
    p.hp -= dmg;
    p.invuln = P.invulnTime;
    this.hud.flashDamage();
    this.hud.float(this.tmp.set(p.pos.x, p.pos.y + p.height + 0.3, p.pos.z), `-${dmg}`, 'hurt');

    const fr = this.frame;
    let kx, kz;
    if (this.mode === '3d') {
      kx = p.pos.x - enemy.pos.x;
      kz = p.pos.z - enemy.pos.z;
    } else {
      const s = Math.sign(fr.u2(p.pos.x - enemy.pos.x, p.pos.z - enemy.pos.z)) || 1;
      kx = fr.r.x * s;
      kz = fr.r.z * s;
    }
    const len = Math.hypot(kx, kz) || 1;
    p.knock.x += kx / len * 6;
    p.knock.z += kz / len * 6;

    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
      this.state = 'lose';
      this.hud.showOverlay('失败', '生命值耗尽');
    }
  }

  updatePhysics(dt) {
    const list = [this.player, ...this.enemies].filter((e) => e.alive);
    for (const e of list) integrate(e, dt);
    separateEntities(list, this.mode, this.frame);
    for (const e of list) collideWorld(e, this.mode, this.world.obstacles, this.frame);
  }

  updateTimers(dt) {
    const p = this.player;
    if (p.invuln > 0) p.invuln -= dt;

    for (const e of this.enemies) {
      if (e.flash > 0) e.flash -= dt;
      if (e.shieldFlash > 0) e.shieldFlash -= dt;
      if (!e.alive && e.deathTimer > 0) {
        e.deathTimer -= dt;
        const s = Math.max(e.deathTimer / DEATH_TIME, 0);
        e.group.scale.setScalar(s);
        if (s <= 0) e.group.visible = false;
      }
    }

    if (this.attackFxTimer > 0) {
      this.attackFxTimer -= dt;
      const k = Math.max(this.attackFxTimer / ATTACK_FX_TIME, 0);
      this.attackFx.material.opacity = 0.45 * k;
      this.attackFx.scale.setScalar(P.attackRange * (0.7 + 0.5 * (1 - k)));
      if (this.attackFxTimer <= 0) this.attackFx.visible = false;
    }
  }

  updateVisuals(dt, camera) {
    const p = this.player, mode = this.mode, blend = this.rig.blend;

    p.group.position.copy(p.pos);
    p.group.rotation.y = Math.atan2(p.facing.x, p.facing.z);
    if (p.attackAnim < P.attackAnimTime) {
      p.attackAnim += dt;
      const t = easeOutCubic(Math.min(p.attackAnim / P.attackAnimTime, 1));
      // 三维绕竖轴横扫，二维在面向平面内竖劈
      if (mode === '3d') p.sword.rotation.set(0, lerp(-1.4, 1.4, t), 0);
      else p.sword.rotation.set(lerp(-1.2, 1.2, t), 0, 0);
    } else if (mode === '3d') {
      p.sword.rotation.set(0, 0.7, 0);
    } else {
      p.sword.rotation.set(-0.3, 0, 0);
    }
    p.body.visible = p.alive && (p.invuln <= 0 || Math.floor(p.invuln * 14) % 2 === 0);
    p.nose.visible = p.alive;
    p.sword.visible = p.alive;

    const enemyOpacity = lerp(1, 0.7, blend);
    for (const e of this.enemies) {
      e.group.position.copy(e.pos);
      e.group.rotation.y = e.yaw;
      const windup = e.state === 'windup' ? 1 - e.timer / e.def.windup : 0;
      e.material.emissive.setHex(e.flash > 0 ? 0xffffff : 0xff6a00);
      e.material.emissiveIntensity = e.flash > 0 ? e.flash / 0.12 * 1.5 : windup * 0.9;
      e.material.opacity = enemyOpacity;
      const ratio = Math.max(e.hp / e.maxHp, 0);
      e.hpFill.scale.x = ratio;
      e.hpFill.position.x = -0.6 * (1 - ratio);
      e.hpBar.visible = e.alive;
      e.hpBar.quaternion.copy(camera.quaternion);

      if (e.shieldMat) {
        e.shieldMat.emissive.setHex(0xffffff);
        e.shieldMat.emissiveIntensity = e.shieldFlash > 0 ? e.shieldFlash / 0.18 * 1.2 : 0;
      }
      if (e.spearPivot) {
        // 出手时沿朝向突刺，蓄力/收招时收回
        const lunge = e.state === 'active' ? Math.sin(Math.PI * (1 - e.timer / e.def.active)) * 1.1 : 0;
        e.spearPivot.position.z = -0.6 + lunge;
      }
    }
  }
}
