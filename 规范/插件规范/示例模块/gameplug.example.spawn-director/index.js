// 示例模块入口：仅用于演示 module.json 规范，平台当前不会执行模块代码。
export const manifest = {
  id: 'gameplug.example.spawn-director',
  version: '1.0.0'
};

export function pickMonster(monsters, slot) {
  if (!monsters || !monsters.length) return null;
  return monsters[(slot.seed || 0) % monsters.length];
}