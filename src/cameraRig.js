import * as THREE from 'three';
import { CONFIG } from './config.js';

const C = CONFIG.camera;
const HALF = CONFIG.arena.half;
const { lerp, degToRad, clamp } = THREE.MathUtils;

// 同一套三维场景，两台摄像机。
// 三维：绕玩家轨道的透视摄像机（yaw 可自由旋转、pitch 有限范围），yaw 即投影角 θ。
// 过渡期间用透视摄像机做“推轨变焦”：FOV 收窄到接近 0°，同时把机位沿视线推远，
// 使焦点平面的取景范围保持不变，透视逐渐变平；t=1 时再无缝切到真正的正交侧视摄像机。
export class CameraRig {
  constructor() {
    this.persp = new THREE.PerspectiveCamera(C.fov3d, 1, 0.3, 300);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 300);
    this.active = this.persp;
    this.t = 0;        // 0 = 三维，1 = 二维
    this.blend = 0;    // 平滑后的 t，供其他系统（雾、材质透明度）同步使用
    this.focus = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.aspect = 1;
    this.yaw = 0;
    this.pitch = degToRad(C.pitch3d);
    // 三维摄像机在焦点平面上的半视高
    this.K3d = C.dist3d * Math.tan(degToRad(C.fov3d / 2));
  }

  reset(pos) {
    this.t = 0;
    this.blend = 0;
    this.focus.copy(pos);
    this.active = this.persp;
    this.yaw = 0;
    this.pitch = degToRad(C.pitch3d);
  }

  // 右键拖动：dx 向右转，dy 向下压低视角
  rotate(dx, dy) {
    this.yaw += dx * C.orbitSensitivity;
    this.pitch = clamp(this.pitch + dy * C.orbitSensitivity, degToRad(C.minPitch), degToRad(C.maxPitch));
  }

  resize(w, h) {
    this.aspect = w / h;
    const halfW = C.halfHeight2d * this.aspect;
    this.ortho.left = -halfW;
    this.ortho.right = halfW;
    this.ortho.top = C.halfHeight2d;
    this.ortho.bottom = -C.halfHeight2d;
    this.ortho.updateProjectionMatrix();
  }

  // frame：当前投影坐标系（三维时跟随 yaw，二维时已锁定）
  update(dt, playerPos, mode, fog, frame) {
    const target = mode === '2d' ? 1 : 0;
    const step = dt / C.transitionTime;
    this.t = this.t < target ? Math.min(target, this.t + step) : Math.max(target, this.t - step);
    this.blend = this.t * this.t * (3 - 2 * this.t);

    this.focus.lerp(playerPos, 1 - Math.exp(-C.followRate * dt));

    const e = this.blend;
    const fov = lerp(C.fov3d, C.fov2d, e);
    const K = lerp(this.K3d, C.halfHeight2d, e);
    const pitch = lerp(this.pitch, 0, e);
    const dist = K / Math.tan(degToRad(fov / 2));

    // 二维：沿 u 轴水平跟随，并夹在场地投影范围内
    const fu = frame.u(this.focus), fw = frame.w(this.focus);
    const extent = HALF * (Math.abs(frame.cos) + Math.abs(frame.sin));
    const clampU = Math.max(0, extent + 2 - C.halfHeight2d * this.aspect);
    const tu = lerp(fu, clamp(fu, -clampU, clampU), e);
    const tv = lerp(this.focus.y, C.focusHeight2d, e);
    frame.toWorld(tu, tv, fw, this.target);

    if (this.t >= 1) {
      this.active = this.ortho;
      this.ortho.position.copy(this.target).addScaledVector(frame.n, C.orthoDist);
      this.ortho.lookAt(this.target);
      fog.near = C.orthoDist;
      fog.far = C.orthoDist + 50;
    } else {
      this.active = this.persp;
      this.persp.aspect = this.aspect;
      this.persp.fov = fov;
      this.persp.near = Math.max(0.3, dist - 60);
      this.persp.far = dist + 80;
      this.persp.updateProjectionMatrix();
      // 机位在目标点的 w 正方向（摄像机一侧）并抬高
      this.persp.position.copy(this.target)
        .addScaledVector(frame.n, dist * Math.cos(pitch))
        .addScaledVector(THREE.Object3D.DEFAULT_UP, dist * Math.sin(pitch));
      this.persp.lookAt(this.target);
      fog.near = lerp(45, dist, e);
      fog.far = lerp(130, dist + 50, e);
    }
    return this.active;
  }
}
