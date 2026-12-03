import { CONFIG } from './config.js';
import { combatDistance } from './entities.js';
import { wrapAngle, spearRegion, spearHitsPlayer, fanRegion, fanHitsPlayer } from './combatGeometry.js';

// 相对“朝向玩家”方向的偏转角候选（弧度），用于绕开障碍物
const CANDIDATES = [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 状态机：chase → windup → active（区域攻击才有）→ recover；受击进入 stun
export function updateEnemy(e, game, dt) {
  if (!e.alive) return;
  const def = e.def, p = game.player, mode = game.mode, frame = game.frame;
  e.attackCooldown -= dt;
  e.jumpCooldown -= dt;

  const dist = combatDistance(e, p, mode, frame);
  const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
  const aimYaw = Math.atan2(dx, dz);
  let dirX = 0, dirZ = 0, turnTo = e.yaw;

  switch (e.state) {
    case 'stun':
      e.timer -= dt;
      if (e.timer <= 0) e.state = 'chase';
      break;

    case 'windup':
      e.timer -= dt;
      // 蓄力中转向玩家；区域攻击在出手前 lockTime 内锁定方向，给玩家明确的闪避窗口
      if (!(def.lockTime > 0) || e.timer > def.lockTime) turnTo = aimYaw;
      if (e.timer <= 0) {
        if (def.active) {
          e.state = 'active';
          e.timer = def.active;
          e.hitDone = false;
          e.attackYaw = e.yaw; // 出招方向锁定
        } else {
          if (p.alive && dist <= def.attackRange + 0.5) game.damagePlayer(e);
          e.state = 'recover';
          e.timer = def.recover;
          e.attackCooldown = def.cooldown;
        }
      }
      break;

    case 'active':
      e.timer -= dt;
      e.yaw = e.attackYaw;
      if (!e.hitDone && p.alive && areaHits(e, p, mode, frame)) {
        e.hitDone = true;
        game.damagePlayer(e);
      }
      if (e.timer <= 0) {
        e.state = 'recover';
        e.timer = def.recover;
        e.attackCooldown = def.cooldown;
      }
      break;

    case 'recover':
      e.timer -= dt;
      turnTo = aimYaw;
      if (e.timer <= 0) e.state = 'chase';
      break;

    default: // chase
      turnTo = aimYaw;
      // 触发攻击：按当前模式下的距离；三维下还要求玩家在朝向附近
      const arc = def.fan ? def.fan.halfAngle * 0.8 : 0.5;
      if (p.alive && dist <= def.triggerRange && e.attackCooldown <= 0
          && (mode === '2d' || Math.abs(wrapAngle(aimYaw - e.yaw)) <= arc)) {
        e.state = 'windup';
        e.timer = def.windup;
        break;
      }
      if (p.alive) [dirX, dirZ] = steer(e, game, dx, dz, mode, frame);
      // 被障碍物挡住且顶部够得着 → 跳上去继续追
      if (e.hitWall && e.grounded && e.jumpCooldown <= 0 && def.canJump) {
        const rise = (e.hitWall.top ?? e.hitWall.max.y) - e.pos.y;
        if (rise > 0.3 && rise < 1.95) {
          e.vel.y = CONFIG.player.jump;
          e.jumpCooldown = def.jumpCooldown;
        }
      }
  }

  // 平滑转向（巨兽转身慢）；active 期间方向已锁定
  if (e.state !== 'active') {
    const diff = wrapAngle(turnTo - e.yaw);
    e.yaw += clamp(diff, -def.turnRate * dt, def.turnRate * dt);
  }

  // 水平速度向目标方向阻尼逼近，击退会随之自然衰减
  const k = 1 - Math.exp(-def.accel * dt);
  e.vel.x += (dirX * def.speed - e.vel.x) * k;
  e.vel.z += (dirZ * def.speed - e.vel.z) * k;
}

// 区域攻击命中判定（长枪矩形 / 巨兽扇形），二维模式按投影区域判定
function areaHits(e, p, mode, frame) {
  if (e.def.spear) return spearHitsPlayer(spearRegion(e, e.attackYaw), p, mode, frame);
  return fanHitsPlayer(fanRegion(e, e.attackYaw), p, mode, frame);
}

function steer(e, game, dx, dz, mode, frame) {
  // 二维：沿 u 轴朝玩家走；被障碍物投影挡住时由跳跃逻辑处理
  if (mode === '2d') {
    const du = frame.u2(dx, dz);
    return Math.abs(du) > 0.05 ? [Math.sign(du) * frame.r.x, Math.sign(du) * frame.r.z] : [0, 0];
  }

  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return [0, 0];
  const tx = dx / len, tz = dz / len;
  let best = [0, 0], bestScore = -Infinity;
  for (const a of CANDIDATES) {
    const c = Math.cos(a), s = Math.sin(a);
    const ux = tx * c - tz * s, uz = tx * s + tz * c;
    const px = e.pos.x + ux * (e.radius + 1.0), pz = e.pos.z + uz * (e.radius + 1.0);
    const blocked = game.world.obstacles.some((ob) =>
      ob.max.y > e.pos.y + 0.5 && ob.min.y < e.pos.y + e.height
      && px > ob.min.x - e.radius && px < ob.max.x + e.radius
      && pz > ob.min.z - e.radius && pz < ob.max.z + e.radius);
    // 偏好朝向玩家的方向；探测点被挡则重罚；对上次方向加一点惯性避免抖动
    const score = ux * tx + uz * tz - (blocked ? 2 : 0) + 0.2 * (ux * e.steer.x + uz * e.steer.z);
    if (score > bestScore) { bestScore = score; best = [ux, uz]; }
  }
  e.steer.set(best[0], 0, best[1]);
  return best;
}
