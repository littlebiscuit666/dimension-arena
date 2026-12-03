export const CONFIG = {
  arena: { half: 20 },          // 场地半宽：x/z ∈ [-20, 20]
  gravity: 25,

  player: {
    radius: 0.5, height: 2, speed: 6.5, jump: 10, hp: 100,
    damage: 20, attackRange: 2.0, attackOffset: 1.0,
    attackCooldown: 0.35, attackAnimTime: 0.22, invulnTime: 0.6,
    color: 0x2f7bff,
  },

  // 基础近战小兵
  enemy: {
    radius: 0.5, height: 2, speed: 3.4, hp: 60, damage: 8, color: 0xff3b3b,
    attackRange: 1.7, triggerRange: 1.7, windup: 0.4, recover: 0.45, cooldown: 1.3, stun: 0.3,
    jumpCooldown: 1.0, accel: 10, turnRate: 8, canJump: true,
  },

  // 新增敌人类型。字段含义与 enemy 相同，另有各自的攻击/防御区域参数
  enemyTypes: {
    grunt: null, // 使用 CONFIG.enemy

    // 盾牌骑士：身体前方有独立的盾牌碰撞体。重甲转身慢（2.5 rad/s），三维下可绕到侧翼出手
    knight: {
      radius: 0.55, height: 2.1, speed: 2.5, hp: 100, damage: 12, color: 0x9aa5b8,
      attackRange: 1.8, triggerRange: 1.8, windup: 0.55, recover: 0.6, cooldown: 1.6, stun: 0.25,
      jumpCooldown: 1.2, accel: 8, turnRate: 2.5, canJump: true,
      // 盾牌略窄于身体（直径 1.1）：隔着纵深正对摄像机时，身体两侧会在投影中露出
      shield: { front: 0.5, width: 0.9, thickness: 0.2, height: 2.1 },
    },

    // 长枪士兵：从身前刺出的矩形攻击区；出手前 0.15s 锁定方向
    lancer: {
      radius: 0.5, height: 2, speed: 3.0, hp: 50, damage: 14, color: 0xc45a9a,
      triggerRange: 3.3, windup: 0.6, active: 0.18, recover: 0.6, cooldown: 1.6, stun: 0.35, lockTime: 0.15,
      jumpCooldown: 1.2, accel: 10, turnRate: 7, canJump: true,
      spear: { start: 0.4, length: 3.1, width: 0.6, v0: 0.7, v1: 1.5 },
    },

    // 重装巨兽：有方向的扇形范围攻击，霸体（受击不硬直），不会跳跃；出手前 0.35s 锁定方向
    behemoth: {
      radius: 0.9, height: 2.6, speed: 2.0, hp: 160, damage: 22, color: 0xe07b39,
      triggerRange: 2.9, windup: 1.0, active: 0.25, recover: 1.0, cooldown: 2.5, stun: 0, lockTime: 0.35,
      jumpCooldown: 0, accel: 4, turnRate: 2.2, canJump: false, armor: true,
      fan: { radius: 3.6, halfAngle: Math.PI / 3, height: 2.2 },
    },
  },

  colors: { background: 0x0b1020, attackArea: 0xff2d2d, defenseArea: 0xffd24a },

  camera: {
    fov3d: 50, dist3d: 22, pitch3d: 39.5,
    minPitch: 22, maxPitch: 65, orbitSensitivity: 0.0045,   // 右键拖动旋转的范围与灵敏度
    halfHeight2d: 6, fov2d: 0.4, focusHeight2d: 3, orthoDist: 45,
    transitionTime: 0.2, followRate: 10,
  },
};

export const getEnemyDef = (type) => CONFIG.enemyTypes[type] ?? CONFIG.enemy;
