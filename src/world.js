import * as THREE from 'three';
import { CONFIG } from './config.js';

const H = CONFIG.arena.half;

// 障碍物定义：中心 (x, z)、尺寸 (w, h, d)，全部落在 y=0 的地面上。
// 它们的 X/Y 侧视投影彼此有重叠，降维后会拼成可跳跃的“阶梯”。
const OBSTACLE_DEFS = [
  { x: -7, z: -6, w: 4, h: 1.6, d: 4, color: 0x4f7fa8 },
  { x: 6, z: -9, w: 3, h: 2.2, d: 3, color: 0xa8764f },
  { x: 5, z: 5, w: 5, h: 1.0, d: 3, color: 0x4fa89a },
  { x: -9, z: 7, w: 3, h: 1.3, d: 6, color: 0x7d6bb0 },
  { x: 12, z: 9, w: 2.5, h: 1.8, d: 2.5, color: 0xb05a70 },
  { x: -3.75, z: -14, w: 6, h: 0.8, d: 2, color: 0x6f9a55 },
];

export function createWorld(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // 地板用薄盒子而不是平面：侧视时仍能看到一条地面厚度
  const floor = new THREE.Mesh(new THREE.BoxGeometry(H * 2, 0.5, H * 2), new THREE.MeshLambertMaterial({ color: 0x1f2b3d }));
  floor.position.y = -0.25;

  const grid = new THREE.GridHelper(H * 2, H, 0x3d5270, 0x2b3b52);
  grid.position.y = 0.012;

  const outer = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshBasicMaterial({ color: 0x0d1424 }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.5;

  const rimMat = new THREE.MeshLambertMaterial({ color: 0x3a7bd5 });
  const rims = [
    [H * 2, 0.12, 0.3, 0, H - 0.15], [H * 2, 0.12, 0.3, 0, -H + 0.15],
    [0.3, 0.12, H * 2, H - 0.15, 0], [0.3, 0.12, H * 2, -H + 0.15, 0],
  ].map(([w, h, d, x, z]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rimMat);
    m.position.set(x, h / 2, z);
    return m;
  });
  group.add(floor, grid, outer, ...rims);

  const obstacles = [], obstacleMats = [], edgeMats = [];
  for (const def of OBSTACLE_DEFS) {
    const geom = new THREE.BoxGeometry(def.w, def.h, def.d);
    const mat = new THREE.MeshLambertMaterial({ color: def.color, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(def.x, def.h / 2, def.z);

    const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b1020, transparent: true, opacity: 0.7 });
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geom), edgeMat));
    group.add(mesh);

    obstacles.push({
      min: new THREE.Vector3(def.x - def.w / 2, 0, def.z - def.d / 2),
      max: new THREE.Vector3(def.x + def.w / 2, def.h, def.z + def.d / 2),
    });
    obstacleMats.push(mat);
    edgeMats.push(edgeMat);
  }

  const hemi = new THREE.HemisphereLight(0xaabbff, 0x223044, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(12, 24, 10);
  scene.add(hemi, sun);

  return {
    obstacles,
    // 维度过渡时降低障碍物不透明度，侧视时能看清被挡住的角色
    setBlend(e) {
      const o = THREE.MathUtils.lerp(1, 0.4, e);
      for (const m of obstacleMats) m.opacity = o;
      for (const m of edgeMats) m.opacity = 0.7 * o;
    },
  };
}
