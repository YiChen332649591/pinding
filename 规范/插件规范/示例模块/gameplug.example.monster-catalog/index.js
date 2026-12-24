// 示例模块入口：仅用于演示 module.json 规范，平台当前不会执行模块代码。
export const manifest = {
  id: 'gameplug.example.monster-catalog',
  version: '1.0.0'
};

export const monsters = [
  { id: 'slime', name: '史莱姆', hp: 12, speed: 1.2, ai: 'chase', damage: 3 }
];