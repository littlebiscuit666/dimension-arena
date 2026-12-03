// 投影坐标系：三维坐标 (x, y, z) 在角度 θ 下
//   横向 u = x cosθ + z sinθ
//   高度 v = y
//   纵深 w = -x sinθ + z cosθ
// 三维模式下 θ 跟随摄像机水平朝向；降维后锁定，直到升维。
import * as THREE from 'three';
import { projectedObstacle } from './combatGeometry.js';

export class ProjectionFrame {
  constructor() {
    this.theta = 0;
    this.cos = 1;
    this.sin = 0;
    this.r = new THREE.Vector3(1, 0, 0);   // u 轴单位向量（屏幕右方）
    this.n = new THREE.Vector3(0, 0, 1);   // w 轴单位向量（指向摄像机一侧）
    this.obstacleUV = [];                   // 障碍物在 (u, v) 平面上的投影 AABB
  }

  setAngle(theta, obstacles) {
    this.theta = theta;
    this.cos = Math.cos(theta);
    this.sin = Math.sin(theta);
    this.r.set(this.cos, 0, this.sin);
    this.n.set(-this.sin, 0, this.cos);
    this.obstacleUV = obstacles.map((ob) => projectedObstacle(ob, this));
  }

  u(p) { return p.x * this.cos + p.z * this.sin; }
  u2(x, z) { return x * this.cos + z * this.sin; }
  w(p) { return -p.x * this.sin + p.z * this.cos; }

  // (u, v, w) → 世界坐标
  toWorld(u, v, w, out) {
    return out.set(u * this.cos - w * this.sin, v, u * this.sin + w * this.cos);
  }
}
