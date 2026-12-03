import { Game } from './game.js';

const game = new Game(document.getElementById('canvas-host'));
game.start();

// 开发模式下暴露实例，方便在控制台调试维度切换与战斗判定
if (import.meta.env.DEV) window.__game = game;
