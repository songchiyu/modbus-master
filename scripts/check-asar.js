import { listPackage } from '@electron/asar';
import { readFileSync, existsSync } from 'node:fs';

const asarPath = 'dist/win-unpacked/resources/app.asar';
if (!existsSync(asarPath)) { console.error('asar not found:', asarPath); process.exit(1); }

const files = listPackage(asarPath);
const norm = files.map(f => f.replace(/\\/g, '/'));
const has = (p) => norm.some(f => f.toLowerCase().endsWith(p.toLowerCase()));

console.log('=== 关键文件检查 ===');
const checks = [
  ['out/main/index.js', '主进程入口'],
  ['out/preload/index.js', 'preload 桥'],
  ['out/renderer/index.html', '渲染层 HTML'],
  ['package.json', 'package.json'],
  ['node_modules/modbus-serial/index.js', 'modbus-serial 引擎'],
  ['node_modules/@serialport/bindings-cpp/package.json', 'serialport 原生绑定包'],
];
for (const [p, label] of checks) {
  console.log((has(p) ? 'OK   ' : 'MISS ') + label + '  (' + p + ')');
}

// shared 解码层会被 vite 打进 main bundle，源文件不必在 asar，但 main bundle 里应有解码逻辑
console.log('\n=== main bundle 体积 ===');
const mainEntry = files.find(f => f.endsWith('out/main/index.js'));
if (mainEntry) {
  // listPackage 只给路径，用 extractFile 读内容
  const { extractFile } = await import('@electron/asar');
  try {
    const buf = extractFile(asarPath, mainEntry);
    const text = buf.toString('utf8');
    console.log('main/index.js 大小:', buf.length, 'bytes');
    console.log('包含 decode 逻辑:', text.includes('DataView') ? '是' : '否');
    console.log('包含 TYPES 表:', text.includes('float32') && text.includes('uint16') ? '是' : '否');
  } catch (e) { console.log('extractFile 失败:', e.message); }
}

console.log('\n总条目数:', files.length);
