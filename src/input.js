import * as THREE from 'three';

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.presses = [];            // 本帧的一次性按键，帧末清空
    this.mouseNdc = new THREE.Vector2();
    this.mouseSeen = false;
    this.attackHeld = false;
    this.orbitHeld = false;       // 右键按住：拖动旋转摄像机
    this.dragDX = 0;
    this.dragDY = 0;
    this.lastX = 0;
    this.lastY = 0;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.presses.push(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.attackHeld = false; this.orbitHeld = false; });
    window.addEventListener('mousemove', (e) => this.updateMouse(e));
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.attackHeld = false;
      if (e.button === 2) this.orbitHeld = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.attackHeld = true;
      if (e.button === 2) {
        this.orbitHeld = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      }
    });
  }

  updateMouse(e) {
    const r = this.canvas.getBoundingClientRect();
    this.mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.mouseSeen = true;
    if (this.orbitHeld) {
      this.dragDX += e.clientX - this.lastX;
      this.dragDY += e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }
  }

  consumeDrag() {
    const d = { dx: this.dragDX, dy: this.dragDY };
    this.dragDX = 0;
    this.dragDY = 0;
    return d;
  }

  isDown(code) { return this.keys.has(code); }

  consumePress(code) {
    const i = this.presses.indexOf(code);
    if (i < 0) return false;
    this.presses.splice(i, 1);
    return true;
  }

  endFrame() { this.presses.length = 0; }
}
