import * as THREE from 'three';

const TIP_3D = '<b>三维模式</b> · 透视摄像机<br/>右键拖动旋转摄像机；半透明投影平面始终垂直于视线，按 <b>Q</b> 时以当前朝向降维。<br/><span class="lg red">红色</span> = 敌人攻击区域，<span class="lg yellow">黄色</span> = 防御区域（盾牌）。';
const TIP_2D = '<b>二维模式</b> · 正交侧视 · 投影角已锁定<br/>只能在 u / 高度方向移动，纵深 w 冻结；攻击与碰撞忽略 w。<br/>攻击区域、盾牌都按投影后的范围判定。按 <b>Q</b> 升维恢复自由走位。';
const KIND_NAMES = { grunt: '小兵', knight: '盾骑', lancer: '长枪', behemoth: '巨兽' };

export class HUD {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      dim: $('hud-dim'), angle: $('hud-angle'), pos: $('hud-pos'), uvw: $('hud-uvw'), fps: $('hud-fps'),
      enemies: $('hud-enemies'), types: $('hud-types'), hpFill: $('hud-hp-fill'), hp: $('hud-hp'),
      hits: $('hud-hits'), multi: $('hud-multi'), blocks: $('hud-blocks'), chkDebug: $('chk-debug'),
      tip: $('tip-panel'), overlay: $('overlay'), overlayText: $('overlay-text'),
      vignette: $('vignette'), flash: $('dim-flash'), floats: $('float-layer'),
    };
    this.floats = [];
    this.acc = 0;
    this.vignetteT = 0;
    this.is2d = null;
    this.tmp = new THREE.Vector3();
    this.camDir = new THREE.Vector3();

    $('btn-reset').addEventListener('click', () => this.onResetCb?.());
    $('btn-again').addEventListener('click', () => this.onResetCb?.());
    this.el.chkDebug.addEventListener('change', () => this.onDebugCb?.(this.el.chkDebug.checked));
  }

  onReset(fn) { this.onResetCb = fn; }
  onDebug(fn) { this.onDebugCb = fn; }

  update(game, camera, dt) {
    this.acc += dt;
    if (this.acc >= 0.1) {
      this.acc = 0;
      const p = game.player, fr = game.frame, mode = game.mode, t = game.rig.t;
      const switching = t > 0 && t < 1;
      const deg = Math.round(((THREE.MathUtils.radToDeg(fr.theta) % 360) + 360) % 360) % 360;
      this.el.dim.textContent = switching ? `切换中 ${Math.round(t * 100)}%` : (mode === '2d' ? '2D · 正交' : '3D · 透视');
      this.el.dim.className = 'v ' + (mode === '2d' ? 'dim-2d' : 'dim-3d');
      this.el.angle.textContent = switching ? '…' : (mode === '2d' ? `θ ${deg}° · 已锁定` : `θ ${deg}° · 跟随摄像机`);
      this.el.pos.textContent = `x ${p.pos.x.toFixed(2)}  y ${p.pos.y.toFixed(2)}  z ${p.pos.z.toFixed(2)}`;
      this.el.uvw.textContent = `u ${fr.u(p.pos).toFixed(2)}  w ${fr.w(p.pos).toFixed(2)}`;
      this.el.fps.textContent = game.fps.toFixed(0);

      const counts = {};
      let alive = 0;
      for (const e of game.enemies) {
        const c = (counts[e.kind] ??= { total: 0, alive: 0 });
        c.total++;
        if (e.alive) { c.alive++; alive++; }
      }
      this.el.enemies.textContent = `存活 ${alive} / ${game.enemies.length}`;
      this.el.types.textContent = Object.entries(counts).map(([k, c]) => `${KIND_NAMES[k] ?? k} ${c.alive}/${c.total}`).join(' · ');
      this.el.hp.textContent = `${Math.max(p.hp, 0) | 0} / ${p.maxHp}`;
      this.el.hpFill.style.width = `${Math.max(p.hp / p.maxHp, 0) * 100}%`;
      this.el.hits.textContent = game.stats.lastHits;
      this.el.multi.textContent = `${game.stats.multiHits} 次`;
      this.el.blocks.textContent = `${game.stats.lastBlocks} / ${game.stats.blocks}`;

      if (this.is2d !== (game.mode === '2d')) {
        this.is2d = game.mode === '2d';
        this.el.tip.innerHTML = this.is2d ? TIP_2D : TIP_3D;
        this.el.tip.className = 'panel ' + (this.is2d ? 'is-2d' : 'is-3d');
      }
    }

    // 伤害数字 / 多重命中提示：世界坐标投影到屏幕
    const w = window.innerWidth, h = window.innerHeight;
    camera.getWorldDirection(this.camDir);
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt;
      f.pos.y += dt * 1.6;
      this.tmp.copy(f.pos).sub(camera.position);
      const behind = this.tmp.dot(this.camDir) < 0;
      this.tmp.copy(f.pos).project(camera);
      if (f.life <= 0 || behind) { f.el.remove(); this.floats.splice(i, 1); continue; }
      f.el.style.transform = `translate(-50%,-50%) translate(${(this.tmp.x + 1) / 2 * w}px, ${(1 - this.tmp.y) / 2 * h}px)`;
      f.el.style.opacity = Math.min(1, f.life / 0.3).toFixed(2);
    }

    if (this.vignetteT > 0) {
      this.vignetteT -= dt;
      this.el.vignette.style.opacity = Math.max(this.vignetteT / 0.35, 0).toFixed(2);
    }
  }

  float(pos, text, cls = 'dmg') {
    const el = document.createElement('div');
    el.className = `float ${cls}`;
    el.textContent = text;
    this.el.floats.appendChild(el);
    this.floats.push({
      el,
      pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6)),
      life: 0.8,
    });
  }

  flashDamage() { this.vignetteT = 0.35; }

  flashDimension() {
    const s = this.el.flash.style;
    s.transition = 'none';
    s.opacity = '0.2';
    requestAnimationFrame(() => { s.transition = 'opacity 0.25s'; s.opacity = '0'; });
  }

  showOverlay(title, sub) {
    this.el.overlayText.innerHTML = `${title}<small>${sub}</small>`;
    this.el.overlay.classList.remove('hidden');
  }

  hideOverlay() { this.el.overlay.classList.add('hidden'); }
}
